import type {
  OAuthAuthorizationServerInformation,
  OAuthClientInformation,
  OAuthClientProvider,
  OAuthTokens,
} from "@ai-sdk/mcp";

import type { ApiKeyCredentialStore } from "../api-key-credential-store";

export const CALLBACK_PATH = "/splice";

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
