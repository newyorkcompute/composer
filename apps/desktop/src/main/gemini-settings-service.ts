import { MusicNotConfiguredError } from "@composer/ai-music/errors";
import type { ApiKeyCredentialStore } from "./api-key-credential-store";
import { ApiKeySettingsService } from "./api-key-settings-service";

export type GeminiServiceEnvironment = {
  GEMINI_API_KEY?: string;
  GOOGLE_API_KEY?: string;
};

export interface GeminiSettingsServiceDeps {
  env?: GeminiServiceEnvironment;
  fetch?: typeof fetch;
}

const GEMINI_MODELS_URL =
  "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1";

export class GeminiSettingsService extends ApiKeySettingsService {
  constructor(
    credentialStore: ApiKeyCredentialStore,
    { env = {}, fetch }: GeminiSettingsServiceDeps = {},
  ) {
    super(
      credentialStore,
      {
        name: "Gemini",
        getEnvironmentKey: () =>
          env.GEMINI_API_KEY ??
          env.GOOGLE_API_KEY ??
          process.env.GEMINI_API_KEY ??
          process.env.GOOGLE_API_KEY,
        testRequest: (apiKey) => ({
          url: GEMINI_MODELS_URL,
          headers: { "x-goog-api-key": apiKey },
        }),
        createNotConfiguredError: () =>
          new MusicNotConfiguredError("GEMINI_API_KEY is not configured"),
      },
      fetch,
    );
  }
}
