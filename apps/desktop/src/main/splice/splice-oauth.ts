import http from "node:http";

import type {
  OAuthAuthorizationServerInformation,
  OAuthClientInformation,
  OAuthClientProvider,
  OAuthTokens,
} from "@ai-sdk/mcp";

import type { ApiKeyCredentialStore } from "../api-key-credential-store";

const CALLBACK_PATH = "/splice";
const SIGN_IN_TIMEOUT_MS = 5 * 60_000;
const DONE_PAGE =
  "<!doctype html><meta charset=utf-8><title>Composer</title><p>You can close this tab and go back to Composer.</p>";

/** Splice wants the person to sign in, and nobody asked for that right now. */
export class SpliceSignInRequiredError extends Error {
  constructor() {
    super("Splice signed you out. Connect again to keep searching.");
    this.name = "SpliceSignInRequiredError";
  }
}

export interface SpliceCredentials {
  client?: OAuthClientInformation;
  server?: OAuthAuthorizationServerInformation;
  tokens?: OAuthTokens;
}

/** Keeps the sign-in with Splice in one encrypted file. */
export class SpliceCredentialStore {
  constructor(private readonly store: Pick<ApiKeyCredentialStore, "get" | "set" | "remove">) {}

  async load(): Promise<SpliceCredentials> {
    const saved = await this.store.get();
    return saved ? (JSON.parse(saved) as SpliceCredentials) : {};
  }

  save(credentials: SpliceCredentials): Promise<void> {
    return this.store.set(JSON.stringify(credentials));
  }

  clear(): Promise<void> {
    return this.store.remove();
  }
}

export interface SignInPrompt {
  redirectUrl: string;
  open: (url: URL) => Promise<void>;
}

/** Without a `prompt`, it renews a sign-in but never starts one. */
export function createSpliceAuthProvider(
  credentials: SpliceCredentials,
  save: (credentials: SpliceCredentials) => Promise<void>,
  prompt?: SignInPrompt,
): OAuthClientProvider {
  const redirectUrl = prompt?.redirectUrl ?? `http://127.0.0.1${CALLBACK_PATH}`;
  const state = crypto.randomUUID();
  let verifier = "";
  const update = async (change: Partial<SpliceCredentials>) => {
    Object.assign(credentials, change);
    // Half a sign-in is of no use after a restart.
    if (credentials.tokens) await save(credentials);
  };
  return {
    redirectUrl,
    clientMetadata: {
      client_name: "Composer",
      application_type: "native",
      redirect_uris: [redirectUrl],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: "openid offline_access",
    },
    clientInformation: () => credentials.client,
    isClientInformationDynamicallyRegistered: () => true,
    saveClientInformation: (client) => update({ client }),
    authorizationServerInformation: () => credentials.server,
    saveAuthorizationServerInformation: (server) => update({ server }),
    tokens: () => credentials.tokens,
    saveTokens: (tokens) => update({ tokens }),
    invalidateCredentials: async (scope) => {
      if (scope === "all" || scope === "client") delete credentials.client;
      if (scope === "all" || scope === "tokens") delete credentials.tokens;
    },
    state: () => state,
    storedState: () => state,
    codeVerifier: () => verifier,
    saveCodeVerifier: (next) => {
      verifier = next;
    },
    redirectToAuthorization: async (url) => {
      if (!prompt) throw new SpliceSignInRequiredError();
      await prompt.open(url);
    },
  };
}

export interface SignInCallback {
  code: string;
  state?: string;
  issuer?: string;
}

export interface SignInListener {
  redirectUrl: string;
  callback: Promise<SignInCallback>;
  close: () => void;
}

/** Waits on this computer for the browser to come back from Splice's sign-in page. */
export async function listenForSignIn(signal: AbortSignal): Promise<SignInListener> {
  const { promise: callback, resolve, reject } = Promise.withResolvers<SignInCallback>();
  // The caller may give up before it waits for this.
  callback.catch(() => undefined);

  const server = http.createServer((request, response) => {
    // Null for a path such as `//`, which any program on this computer can ask for.
    const url = URL.parse(request.url ?? "/", "http://127.0.0.1");
    const code = url?.searchParams.get("code");
    const failure = url?.searchParams.get("error");
    if (url?.pathname !== CALLBACK_PATH || (!code && !failure)) {
      response.writeHead(404).end();
      return;
    }
    response
      .writeHead(200, { "content-type": "text/html; charset=utf-8", connection: "close" })
      .end(DONE_PAGE);
    if (code) {
      resolve({
        code,
        state: url.searchParams.get("state") ?? undefined,
        issuer: url.searchParams.get("iss") ?? undefined,
      });
    } else {
      reject(new Error("Splice did not sign you in. Try connecting again."));
    }
  });
  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", done);
  });

  const timeout = setTimeout(
    () => reject(new Error("Signing in to Splice took too long. Try connecting again.")),
    SIGN_IN_TIMEOUT_MS,
  );
  const cancel = () => reject(new Error("Signing in to Splice was cancelled."));
  signal.addEventListener("abort", cancel, { once: true });
  if (signal.aborted) cancel();

  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No port for the sign-in.");
  return {
    redirectUrl: `http://127.0.0.1:${address.port}${CALLBACK_PATH}`,
    callback,
    close: () => {
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      server.close();
    },
  };
}
