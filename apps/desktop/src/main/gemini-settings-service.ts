import {
  geminiApiKeySchema,
  type GeminiConnectionTestResult,
  type GeminiSettingsStatus,
} from "@composer/desktop/shared/gemini-settings";

import { GeminiCredentialStore } from "./gemini-credential-store";
import { MusicNotConfiguredError } from "./music-service";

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

export class GeminiSettingsService {
  constructor(
    private readonly credentialStore: GeminiCredentialStore,
    private readonly deps: GeminiSettingsServiceDeps = {},
  ) {}

  async getStatus(): Promise<GeminiSettingsStatus> {
    const storedKey = await this.credentialStore.get();
    if (storedKey) {
      return {
        configured: true,
        source: "stored",
        secureStorageAvailable:
          await this.credentialStore.isEncryptionAvailable(),
      };
    }

    const environmentKey = this.getEnvironmentKey();
    return {
      configured: environmentKey !== null,
      source: environmentKey ? "environment" : "none",
      secureStorageAvailable:
        await this.credentialStore.isEncryptionAvailable(),
    };
  }

  async setApiKey(input: unknown): Promise<GeminiSettingsStatus> {
    const apiKey = geminiApiKeySchema.parse(input);
    await this.credentialStore.set(apiKey);
    return this.getStatus();
  }

  async removeApiKey(): Promise<GeminiSettingsStatus> {
    await this.credentialStore.remove();
    return this.getStatus();
  }

  async resolveApiKey(): Promise<string> {
    const storedKey = await this.credentialStore.get();
    if (storedKey) return storedKey;

    const environmentKey = this.getEnvironmentKey();
    if (environmentKey) return environmentKey;
    throw new MusicNotConfiguredError("GEMINI_API_KEY is not configured");
  }

  async testConnection(): Promise<GeminiConnectionTestResult> {
    const apiKey = await this.resolveApiKey();
    const fetchImpl = this.deps.fetch ?? fetch;
    const response = await fetchImpl(GEMINI_MODELS_URL, {
      method: "GET",
      headers: {
        "x-goog-api-key": apiKey,
      },
    });
    if (!response.ok) {
      throw new Error(`Gemini API returned HTTP ${response.status}.`);
    }
    return { ok: true };
  }

  private getEnvironmentKey(): string | null {
    const value =
      this.deps.env?.GEMINI_API_KEY ??
      this.deps.env?.GOOGLE_API_KEY ??
      process.env.GEMINI_API_KEY ??
      process.env.GOOGLE_API_KEY;
    const trimmed = value?.trim();
    return trimmed || null;
  }
}
