import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

import { SIGN_IN_LINK, type ComposerAccountStatus } from "../shared/composer-account";
import type { ApiKeyCredentialStore } from "./api-key-credential-store";

const REQUEST_TIMEOUT_MS = 15_000;
/** Renews a token this long before it runs out, so it lasts for the request it is for. */
const RENEW_EARLY_MS = 60_000;

const signInSettingsSchema = z.object({
  authorizeUrl: z.url(),
  tokenUrl: z.url(),
  clientId: z.string().min(1),
});
type SignInSettings = z.infer<typeof signInSettingsSchema>;

const tokensSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_in: z.number().positive(),
});

/** What stays on disk, encrypted: enough to stay signed in, but no access token. */
const sessionSchema = z.object({
  refreshToken: z.string().min(1),
  email: z.string().min(1),
  name: z.string().optional(),
});
type Session = z.infer<typeof sessionSchema>;

const PICTURE_HOST = "https://lh3.googleusercontent.com/";
const MAX_PICTURE_BYTES = 1_000_000;

const claimsSchema = z.object({
  email: z.string().min(1),
  // People can change this part themselves, so only a picture at Google counts.
  user_metadata: z
    .object({
      avatar_url: z.string().startsWith(PICTURE_HOST).optional().catch(undefined),
      full_name: z.string().trim().min(1).optional().catch(undefined),
    })
    .optional()
    .catch(undefined),
});

/** Only to show who signed in. Our server checks the token's signature. */
function claimsIn(accessToken: string) {
  const claims = Buffer.from(accessToken.split(".")[1] ?? "", "base64url").toString();
  const { email, user_metadata: about } = claimsSchema.parse(JSON.parse(claims));
  return { email, name: about?.full_name, pictureUrl: about?.avatar_url };
}

const randomText = () => randomBytes(32).toString("base64url");

/** The address in COMPOSER_SERVER_URL, or null. Tokens go there, so only HTTPS or this computer will do. */
export function parseServerUrl(value: string | undefined): string | null {
  if (!value) return null;
  const { origin, protocol, hostname } = new URL(value);
  if (protocol !== "https:" && !["localhost", "127.0.0.1"].includes(hostname)) {
    throw new Error("COMPOSER_SERVER_URL has to start with https://");
  }
  return origin;
}

/** Someone signed in or out, or the same person's name is another one now. */
export type AccountChange = "account" | "name";

/**
 * Signs in to Composer's paid service with the browser, so this app never sees a password.
 * It follows OAuth 2.1 with PKCE: another app that catches the link back can't use its code.
 */
export class ComposerAccount {
  readonly serverUrl: string | null;
  private readonly store: Pick<ApiKeyCredentialStore, "get" | "set" | "remove">;
  private readonly openInBrowser: (url: string) => Promise<void>;
  private readonly listeners = new Set<(change: AccountChange) => void>();

  /** Undefined until the file was read. */
  private session: Session | null | undefined;
  private access: { token: string; renewAt: number } | null = null;
  private renewal: Promise<string | null> | null = null;
  /** A renewal that finished after sign-out ended the session with the new token. */
  private renewalEndedSession = false;
  private started: { state: string; verifier: string; settings: Promise<SignInSettings> } | null = null;

  constructor(options: {
    serverUrl: string | null;
    store: Pick<ApiKeyCredentialStore, "get" | "set" | "remove">;
    openInBrowser: (url: string) => Promise<void>;
  }) {
    this.serverUrl = options.serverUrl;
    this.store = options.store;
    this.openInBrowser = options.openInBrowser;
  }

  async getStatus(): Promise<ComposerAccountStatus> {
    const session = await this.loadSession();
    return {
      isAvailable: this.serverUrl !== null,
      email: session?.email ?? null,
      name: session?.name,
    };
  }

  /**
   * The picture from their Google account, or null without one or when offline.
   * It comes as a data: address, because the window may not load anything from the web.
   */
  async getPicture(): Promise<string | null> {
    try {
      const token = await this.getAccessToken();
      const url = token && claimsIn(token).pictureUrl;
      if (!url) return null;
      const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      const type = response.headers.get("content-type") ?? "";
      if (!response.ok || !type.startsWith("image/")) return null;
      const bytes = Buffer.from(await response.arrayBuffer());
      return bytes.length > MAX_PICTURE_BYTES ? null : `data:${type};base64,${bytes.toString("base64")}`;
    } catch {
      return null;
    }
  }

  /** Calls back after someone signs in or out, or their name changes. Returns a function that stops it. */
  onChange(listener: (change: AccountChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Opens the sign-in page. The browser then calls `finishSignIn` through a link. */
  async signIn(): Promise<void> {
    // Clicking twice opens two windows, and either one may be the one they finish.
    const started = (this.started ??= {
      state: randomText(),
      verifier: randomText(),
      settings: this.loadSignInSettings(),
    });
    const settings = await started.settings.catch((error: unknown) => {
      if (this.started === started) this.started = null;
      throw error;
    });
    const url = new URL(settings.authorizeUrl);
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: settings.clientId,
      redirect_uri: SIGN_IN_LINK,
      scope: "email",
      state: started.state,
      code_challenge: createHash("sha256").update(started.verifier).digest("base64url"),
      code_challenge_method: "S256",
    }).toString();
    await this.openInBrowser(url.toString());
  }

  /** "ignored" is a link that doesn't belong to a sign-in started here. */
  async finishSignIn(link: string): Promise<"signed-in" | "declined" | "ignored"> {
    const answer = URL.canParse(link) ? new URL(link) : null;
    const started = this.started;
    if (!answer || !started || answer.searchParams.get("state") !== started.state) return "ignored";
    this.started = null;
    if (answer.searchParams.get("error") === "access_denied") return "declined";
    const code = answer.searchParams.get("code");
    if (!code) throw new Error(`The sign-in page answered ${answer.searchParams.get("error") ?? "without a code"}.`);

    const tokens = await this.requestTokens(await started.settings, {
      grant_type: "authorization_code",
      code,
      redirect_uri: SIGN_IN_LINK,
      code_verifier: started.verifier,
    });
    if (!tokens) throw new Error("Composer's server didn't accept the sign-in. Try again.");
    const { email, name } = claimsIn(tokens.access_token);
    await this.saveSession({ refreshToken: tokens.refresh_token, email, name });
    this.keepAccess(tokens);
    this.notify();
    return "signed-in";
  }

  async signOut(): Promise<void> {
    const session = await this.loadSession();
    const { access, renewal } = this;
    this.renewalEndedSession = false;
    await this.forgetSession();
    if (session) this.tellServer(this.endOldSession(session, access, renewal));
  }

  /** Signing out also works offline. The session then lives on at the server, but not on this computer. */
  private tellServer(ended: Promise<unknown>): void {
    ended.catch((error: unknown) => console.error("The server could not be told about the sign-out:", error));
  }

  /** Opens the page where people see their credits, add more and change their plan. */
  async openPage(): Promise<void> {
    if (!this.serverUrl) throw new Error("This build of Composer has no server with accounts.");
    await this.openInBrowser(`${this.serverUrl}/account`);
  }

  private async forgetSession(): Promise<void> {
    this.started = null;
    this.access = null;
    this.session = null;
    await this.store.remove();
    this.notify();
  }

  /** A token for our server, or null when signed out. Throws if the server can't be reached. */
  async getAccessToken(): Promise<string | null> {
    if (this.access && Date.now() < this.access.renewAt) return this.access.token;
    // A refresh token works once, so requests that come together share one renewal.
    this.renewal ??= this.renew().finally(() => {
      this.renewal = null;
    });
    return this.renewal;
  }

  private async renew(): Promise<string | null> {
    const session = await this.loadSession();
    if (!session) return null;
    const settings = await this.loadSignInSettings();
    const tokens = await this.requestTokens(settings, {
      grant_type: "refresh_token",
      refresh_token: session.refreshToken,
    });
    // They signed out, or in as someone else, while this was on its way.
    if (this.session !== session) {
      if (tokens) {
        this.renewalEndedSession = true;
        this.tellServer(this.endSessionOf(tokens.access_token));
      }
      return this.access?.token ?? null;
    }
    if (!tokens) {
      await this.forgetSession();
      return null;
    }
    // Kept before the session is saved, so that signing out meanwhile also forgets it.
    this.keepAccess(tokens);
    const { name } = claimsIn(tokens.access_token);
    await this.saveSession({ ...session, refreshToken: tokens.refresh_token, name });
    // It can change, and sessions from before Composer kept it have none.
    if (name !== session.name) this.notify("name");
    return tokens.access_token;
  }

  private async endOldSession(
    { refreshToken }: Session,
    access: typeof this.access,
    renewal: typeof this.renewal,
  ): Promise<void> {
    // A token Composer still accepts can end the session even while a renewal is failing.
    if (access && (await this.endSessionOf(access.token))) return;
    // A refresh token works once. If a renewal is already using it, wait, then try it only if that failed.
    await renewal?.catch(() => null);
    if (this.renewalEndedSession) return;
    const tokens = await this.requestTokens(await this.loadSignInSettings(), {
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    });
    if (tokens) await this.endSessionOf(tokens.access_token);
  }

  /** So that a copy of what was on disk can't be used any more. False if the token is no longer good. */
  private async endSessionOf(accessToken: string): Promise<boolean> {
    const response = await fetch(`${this.serverUrl}/api/desktop/sign-out`, {
      method: "POST",
      headers: { authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.status === 401) return false;
    if (!response.ok) throw new Error(`Composer's server answered ${response.status}.`);
    return true;
  }

  /** Null when the server says that the code or the refresh token is no longer good. */
  private async requestTokens(settings: SignInSettings, fields: Record<string, string>) {
    const response = await fetch(settings.tokenUrl, {
      method: "POST",
      body: new URLSearchParams({ ...fields, client_id: settings.clientId }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.status === 400 || response.status === 401) return null;
    if (!response.ok) throw new Error(`Composer's sign-in server answered ${response.status}.`);
    return tokensSchema.parse(await response.json());
  }

  private async loadSignInSettings(): Promise<SignInSettings> {
    if (!this.serverUrl) throw new Error("This build of Composer has no server to sign in to.");
    const response = await fetch(`${this.serverUrl}/api/desktop/sign-in`, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Composer's server answered ${response.status}.`);
    return signInSettingsSchema.parse(await response.json());
  }

  private async loadSession(): Promise<Session | null> {
    if (!this.serverUrl) return null;
    if (this.session === undefined) {
      // One that can't be read, such as after moving to another Mac, means signing in again.
      const saved = await this.store
        .get()
        .then((text) => text && sessionSchema.parse(JSON.parse(text)))
        .catch(() => null);
      this.session ??= saved || null;
    }
    return this.session;
  }

  private async saveSession(session: Session): Promise<void> {
    this.session = session;
    await this.store.set(JSON.stringify(session));
  }

  private keepAccess(tokens: z.infer<typeof tokensSchema>): void {
    this.access = {
      token: tokens.access_token,
      renewAt: Date.now() + tokens.expires_in * 1000 - RENEW_EARLY_MS,
    };
  }

  private notify(change: AccountChange = "account"): void {
    for (const listener of this.listeners) listener(change);
  }
}
