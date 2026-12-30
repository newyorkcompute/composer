import { createHash, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";

import { CHAT_MODELS, DEFAULT_OPENAI_MODEL, type ChatModelOption } from "@composer/assistant/chat-models";
import { DEFAULT_OPENAI_BASE_URL } from "@composer/desktop/shared/openai-settings";
import type { ChatGptStatus } from "@composer/desktop/shared/chatgpt";

import type { ApiKeyCredentialStore } from "./api-key-credential-store";
import { jwksSchema, readIdToken } from "./chatgpt-id-token";
import { listenForSignIn } from "./sign-in-listener";

const AUTH_URL = "https://auth.openai.com";
/** What a computer that never signed in asks with. OpenAI answers with an id of its own. */
const FIRST_CLIENT_ID = "dynamic_agent_client";
const PLAN_SCOPE = "chatgpt.tokens.use.direct";
const SCOPES = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`;
/** What access is asked for, also when a stand-in answers. */
const RESOURCE = DEFAULT_OPENAI_BASE_URL;

const REQUEST_TIMEOUT_MS = 15_000;
/** Renews a token this long before it runs out, so it lasts for the request it is for. */
const RENEW_EARLY_MS = 60_000;

/** OpenAI's names for a refresh token that will never work again. */
const SESSION_ENDED =
  /invalid_grant|invalid_refresh_token|token_expired|refresh_token_(?:expired|invalidated|reused)/;

const tokensSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_in: z.number().positive(),
  id_token: z.string().optional(),
  scope: z.string().optional(),
});
type Tokens = z.infer<typeof tokensSchema>;

const modelListSchema = z.object({
  models: z.array(z.object({ slug: z.string(), display_name: z.string(), visibility: z.string() })),
});

const savedSchema = z.object({
  /** Tells OpenAI that sign-ins come from the same computer. */
  hostId: z.string(),
  /** Whoever signed in last. OpenAI gives each account its own client id, to use again. */
  account: z.object({ clientId: z.string(), subject: z.string(), email: z.string() }).optional(),
  /** Missing when signed out. The access token is not kept. */
  refreshToken: z.string().optional(),
  models: z.array(z.object({ slug: z.string(), name: z.string() })).default([]),
});
type Saved = z.infer<typeof savedSchema>;

export class ChatGptSignedOutError extends Error {
  constructor() {
    super("ChatGPT signed you out. Sign in again in Settings.");
    this.name = "ChatGptSignedOutError";
  }
}

const randomText = () => randomBytes(32).toString("base64url");

/** Ours have a shorter name and take an effort. The usual one goes first, which makes it the default. */
function toChatModels(models: Saved["models"]): readonly ChatModelOption[] {
  if (models.length === 0) return CHAT_MODELS.openai;
  const options = models.map(
    ({ slug, name }) => CHAT_MODELS.openai.find(({ id }) => id === slug) ?? { id: slug, name },
  );
  const usual = options.filter(({ id }) => id === DEFAULT_OPENAI_MODEL);
  return [...usual, ...options.filter((option) => !usual.includes(option))];
}

export interface PlanSession {
  /** A short name for the account that is safe to save with a song. */
  accountTag: string;
  /** For requests to `apiUrl`. Throws a `ChatGptSignedOutError` once this account is signed out. */
  fetch: typeof fetch;
}

export interface ChatGptPlanOptions {
  /** When false, nobody is signed in or can sign in, whatever is saved. */
  isAvailable: boolean;
  store: Pick<ApiKeyCredentialStore, "get" | "set">;
  openInBrowser: (url: string) => Promise<void>;
  /** A stand-in for OpenAI, to try this without an account. */
  serverUrl?: string;
}

/**
 * Signs in with ChatGPT, so that someone's own Plus or Pro plan pays for GPT in chat. This is
 * OpenAI's way for open-source apps: https://developers.openai.com/siwc/token-sharing-open-source
 */
export class ChatGptPlan {
  readonly apiUrl: string;
  private readonly authUrl: string;
  private readonly listeners = new Set<() => void>();

  private saved: Promise<Saved> | null = null;
  private access: { token: string; renewAt: number } | null = null;
  private renewal: Promise<string | null> | null = null;
  private attempt: AbortController | null = null;
  private hasAskedForModels = false;

  constructor(private readonly options: ChatGptPlanOptions) {
    this.authUrl = options.serverUrl ?? AUTH_URL;
    this.apiUrl = options.serverUrl ? `${options.serverUrl}/v1` : DEFAULT_OPENAI_BASE_URL;
  }

  async getStatus(): Promise<ChatGptStatus> {
    const { isAvailable } = this.options;
    if (!isAvailable) return { isAvailable, email: null, previousEmail: null };
    const { account, refreshToken } = await this.load();
    const email = account?.email ?? null;
    return refreshToken
      ? { isAvailable, email, previousEmail: null }
      : { isAvailable, email: null, previousEmail: email };
  }

  /** The models of this account, or null when signed out. The first is the default. */
  async getModels(): Promise<readonly ChatModelOption[] | null> {
    if (!this.options.isAvailable) return null;
    const { refreshToken, models } = await this.load();
    if (!refreshToken) return null;
    if (!this.hasAskedForModels) {
      // OpenAI adds and removes models. Chat doesn't wait for the answer.
      this.hasAskedForModels = true;
      void this.refreshModels();
    }
    return toChatModels(models);
  }

  /** For requests of the account that is signed in now. Null when signed out. */
  async openSession(): Promise<PlanSession | null> {
    if (!this.options.isAvailable) return null;
    const { account, refreshToken } = await this.load();
    if (!account || !refreshToken) return null;
    return {
      accountTag: createHash("sha256").update(account.subject).digest("hex").slice(0, 12),
      fetch: (input, init) => this.request(account.subject, input, init),
    };
  }

  /** Calls back after someone signs in or out, or their models change. */
  onChange(listener: () => void): void {
    this.listeners.add(listener);
  }

  /** Signs in through the browser. A second call replaces the first. */
  async signIn({ asSomeoneElse = false } = {}): Promise<ChatGptStatus> {
    if (!this.options.isAvailable) throw new Error("This version of Composer can’t use a ChatGPT plan.");
    this.attempt?.abort();
    const attempt = new AbortController();
    this.attempt = attempt;
    const saved = await this.load();
    // Has to be on disk before OpenAI hears of it, or the next sign-in comes from a new computer.
    await this.save(saved);
    const previous = asSomeoneElse ? undefined : saved.account;
    const secrets = { state: randomText(), nonce: randomText(), verifier: randomText() };
    const listener = await listenForSignIn({
      service: "ChatGPT",
      path: "/auth/callback",
      state: secrets.state,
      signal: attempt.signal,
    });
    try {
      const url = new URL(`${this.authUrl}/api/accounts/authorize`);
      url.search = new URLSearchParams({
        response_type: "code",
        client_id: previous?.clientId ?? FIRST_CLIENT_ID,
        redirect_uri: listener.redirectUrl,
        scope: SCOPES,
        resource: RESOURCE,
        state: secrets.state,
        nonce: secrets.nonce,
        code_challenge: createHash("sha256").update(secrets.verifier).digest("base64url"),
        code_challenge_method: "S256",
        ext_agent_host_id: saved.hostId,
        ...(previous ? { login_hint: previous.email } : { agent_name_hint: "Composer" }),
      }).toString();
      await this.options.openInBrowser(url.toString());

      const answer = await listener.callback;
      const clientId = answer.get("client_id") ?? previous?.clientId;
      if (!clientId) throw new Error("ChatGPT did not finish the sign-in. Try again.");
      const tokens = await this.requestTokens({
        grant_type: "authorization_code",
        client_id: clientId,
        code: answer.get("code") ?? "",
        code_verifier: secrets.verifier,
        redirect_uri: listener.redirectUrl,
      });
      if (!tokens?.id_token) throw new Error("ChatGPT did not accept the sign-in. Try again.");
      const keys = jwksSchema.parse(await this.getJson("/.well-known/jwks.json"));
      const identity = readIdToken(tokens.id_token, {
        issuer: this.authUrl,
        clientId,
        nonce: secrets.nonce,
        keys,
      });
      const mayUsePlan = (tokens.scope ?? answer.get("scope") ?? "").split(" ").includes(PLAN_SCOPE);
      if (attempt.signal.aborted || !mayUsePlan) {
        await this.revoke(clientId, tokens.refresh_token).catch(() => undefined);
        throw new Error(
          mayUsePlan
            ? "Signing in to ChatGPT was cancelled."
            : "Composer can’t use this ChatGPT plan. It has to be Plus or Pro, and you have to allow it when you sign in.",
        );
      }
      await this.replaceSession({ ...saved, account: { clientId, ...identity } }, tokens);
    } finally {
      listener.close();
      if (this.attempt === attempt) this.attempt = null;
    }
    await this.refreshModels();
    this.notify();
    return this.getStatus();
  }

  cancelSignIn(): void {
    this.attempt?.abort();
  }

  /** Tries to sign out both here and at ChatGPT, whichever fails. Throws if ChatGPT could not be told, because the app then stays connected there. */
  async signOut(): Promise<void> {
    this.cancelSignIn();
    // It swaps the refresh token for a new one, which is the one to end.
    await this.renewal?.catch(() => null);
    const { refreshToken, ...saved } = await this.load();
    this.access = null;
    const [forgotten, revoked] = await Promise.allSettled([
      this.save({ ...saved, models: [] }),
      refreshToken && saved.account && this.revoke(saved.account.clientId, refreshToken),
    ]);
    this.notify();
    if (revoked.status === "rejected") {
      throw new Error(
        "You are signed out here, but ChatGPT could not be told. To disconnect Composer there too, open Security and login in ChatGPT’s settings.",
        { cause: revoked.reason },
      );
    }
    if (forgotten.status === "rejected") throw forgotten.reason;
  }

  private async request(
    subject: string,
    input: Parameters<typeof fetch>[0],
    init?: RequestInit,
  ): Promise<Response> {
    const token = await this.getAccessToken();
    const response = await this.send(subject, token, input, init);
    if (response.status !== 401) return response;
    // Either the token ended early, or the whole sign-in did. Only renewing it tells.
    const renewed = await this.getAccessToken(token);
    await response.body?.cancel();
    return this.send(subject, renewed, input, init);
  }

  private async send(
    subject: string,
    token: string | null,
    input: Parameters<typeof fetch>[0],
    init?: RequestInit,
  ): Promise<Response> {
    // Someone else can have signed in meanwhile, and this request is not theirs.
    if (!token || !(await this.isSignedIn(subject))) throw new ChatGptSignedOutError();
    const headers = new Headers(init?.headers);
    headers.set("authorization", `Bearer ${token}`);
    // A redirect could take the token somewhere else.
    return fetch(input, { ...init, headers, redirect: "error" });
  }

  private async isSignedIn(subject: string): Promise<boolean> {
    const { account, refreshToken } = await this.load();
    return refreshToken !== undefined && account?.subject === subject;
  }

  /** Null when signed out. `refused` is a token that OpenAI no longer takes. */
  private async getAccessToken(refused?: string | null): Promise<string | null> {
    const { access } = this;
    if (access && access.token !== refused && Date.now() < access.renewAt) return access.token;
    // A refresh token works once, so requests that come together share one renewal.
    this.renewal ??= this.renew().finally(() => {
      this.renewal = null;
    });
    return this.renewal;
  }

  private async renew(): Promise<string | null> {
    const saved = await this.load();
    if (!saved.refreshToken || !saved.account) return null;
    const tokens = await this.requestTokens({
      grant_type: "refresh_token",
      client_id: saved.account.clientId,
      refresh_token: saved.refreshToken,
    });
    const current = await this.load();
    // They signed in again while this was on its way.
    if (current.refreshToken !== saved.refreshToken) return this.access?.token ?? null;
    if (!tokens) {
      this.access = null;
      await this.save({ ...current, refreshToken: undefined });
      this.notify();
      return null;
    }
    await this.replaceSession(current, tokens);
    return tokens.access_token;
  }

  private async replaceSession(saved: Saved, tokens: Tokens): Promise<void> {
    this.access = {
      token: tokens.access_token,
      renewAt: Date.now() + tokens.expires_in * 1000 - RENEW_EARLY_MS,
    };
    await this.save({ ...saved, refreshToken: tokens.refresh_token });
  }

  /** Keeps the list it had if OpenAI can't be reached. */
  private async refreshModels(): Promise<void> {
    this.hasAskedForModels = true;
    try {
      const { account } = await this.load();
      if (!account) return;
      const response = await this.request(account.subject, `${this.apiUrl}/models`, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`OpenAI answered ${response.status}.`);
      const { models: listed } = modelListSchema.parse(await response.json());
      const models = listed
        .filter(({ visibility }) => visibility === "list")
        .map(({ slug, display_name: name }) => ({ slug, name }));
      const saved = await this.load();
      if (!(await this.isSignedIn(account.subject)) || JSON.stringify(models) === JSON.stringify(saved.models)) return;
      await this.save({ ...saved, models });
      this.notify();
    } catch (error) {
      console.error("The models of the ChatGPT plan could not be listed:", error);
    }
  }

  /** Null when OpenAI says that the code or the refresh token is no longer good. */
  private async requestTokens(fields: Record<string, string>): Promise<Tokens | null> {
    const response = await fetch(`${this.authUrl}/api/accounts/oauth/token`, {
      method: "POST",
      body: new URLSearchParams({ ...fields, resource: RESOURCE }),
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.ok) return tokensSchema.parse(await response.json());
    if (response.status < 500 && SESSION_ENDED.test(await response.text())) return null;
    throw new Error(`ChatGPT’s sign-in answered ${response.status}. Try again.`);
  }

  private async revoke(clientId: string, refreshToken: string): Promise<void> {
    const { revocation_endpoint } = z
      .object({ revocation_endpoint: z.url() })
      .parse(await this.getJson("/.well-known/openid-configuration"));
    const response = await fetch(revocation_endpoint, {
      method: "POST",
      body: new URLSearchParams({
        token: refreshToken,
        token_type_hint: "refresh_token",
        client_id: clientId,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`OpenAI answered ${response.status}.`);
  }

  private async getJson(path: string): Promise<unknown> {
    const response = await fetch(`${this.authUrl}${path}`, {
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`OpenAI answered ${response.status}.`);
    return response.json();
  }

  private load(): Promise<Saved> {
    // One that can't be read, such as after moving to another Mac, means signing in again.
    this.saved ??= this.options.store
      .get()
      .then((text) => (text ? savedSchema.parse(JSON.parse(text)) : null))
      .catch(() => null)
      .then((saved) => saved ?? { hostId: `urn:uuid:${randomUUID()}`, models: [] });
    return this.saved;
  }

  private async save(saved: Saved): Promise<void> {
    this.saved = Promise.resolve(saved);
    await this.options.store.set(JSON.stringify(saved));
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}
