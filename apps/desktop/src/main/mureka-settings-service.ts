import { MUREKA_BILLING_URL } from "@composer/ai-music/mureka";
import { MusicNotConfiguredError } from "@composer/ai-music/errors";
import type { ApiKeyCredentialStore } from "./api-key-credential-store";
import { ApiKeySettingsService } from "./api-key-settings-service";

export interface MurekaSettingsServiceDeps {
  env?: { MUREKA_API_KEY?: string };
  fetch?: typeof fetch;
}

export class MurekaSettingsService extends ApiKeySettingsService {
  constructor(
    credentialStore: ApiKeyCredentialStore,
    { env = process.env, fetch }: MurekaSettingsServiceDeps = {},
  ) {
    super(
      credentialStore,
      {
        name: "Mureka",
        getEnvironmentKey: () => env.MUREKA_API_KEY,
        testRequest: (apiKey) => ({
          url: MUREKA_BILLING_URL,
          headers: { Authorization: `Bearer ${apiKey}` },
        }),
        createNotConfiguredError: () =>
          new MusicNotConfiguredError("MUREKA_API_KEY is not configured"),
      },
      fetch,
    );
  }
}
