import type { ApiKeyCredentialStore } from "./api-key-credential-store";
import { ApiKeySettingsService } from "./api-key-settings-service";

/** Fixed, so that ANTHROPIC_BASE_URL in the user's shell can't send a saved key elsewhere. */
export const ANTHROPIC_BASE_URL = "https://api.anthropic.com/v1";

export interface AnthropicSettingsServiceDeps {
  env?: { ANTHROPIC_API_KEY?: string };
  fetch?: typeof fetch;
}

export class AnthropicSettingsService extends ApiKeySettingsService {
  constructor(
    credentialStore: ApiKeyCredentialStore,
    { env, fetch }: AnthropicSettingsServiceDeps = {},
  ) {
    super(
      credentialStore,
      {
        name: "Claude",
        getEnvironmentKey: () => (env ?? process.env).ANTHROPIC_API_KEY,
        testRequest: (apiKey) => ({
          url: `${ANTHROPIC_BASE_URL}/models?limit=1`,
          headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
        }),
        createNotConfiguredError: () =>
          new Error("ANTHROPIC_API_KEY is not configured"),
      },
      fetch,
    );
  }
}
