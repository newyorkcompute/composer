import { ACE_MUSIC_TASKS_URL } from "@composer/ai-music/ace-music";
import { MusicNotConfiguredError } from "@composer/ai-music/errors";
import type { ApiKeyCredentialStore } from "./api-key-credential-store";
import { ApiKeySettingsService } from "./api-key-settings-service";

export interface AceMusicSettingsServiceDeps {
  env?: { ACE_MUSIC_API_KEY?: string };
  fetch?: typeof fetch;
}

export class AceMusicSettingsService extends ApiKeySettingsService {
  constructor(
    credentialStore: ApiKeyCredentialStore,
    { env = process.env, fetch }: AceMusicSettingsServiceDeps = {},
  ) {
    super(
      credentialStore,
      {
        name: "ACE Music",
        getEnvironmentKey: () => env.ACE_MUSIC_API_KEY,
        testRequest: (apiKey) => ({
          url: `${ACE_MUSIC_TASKS_URL}?limit=1`,
          headers: { Authorization: `Bearer ${apiKey}` },
        }),
        createNotConfiguredError: () =>
          new MusicNotConfiguredError("ACE_MUSIC_API_KEY is not configured"),
      },
      fetch,
    );
  }
}
