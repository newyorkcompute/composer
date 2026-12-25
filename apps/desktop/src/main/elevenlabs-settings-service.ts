import { MusicNotConfiguredError } from "@composer/ai-music/errors";
import {
  elevenLabsApiKeySchema,
  type ElevenLabsConnectionTestResult,
  type ElevenLabsSettingsStatus,
} from "@composer/desktop/shared/elevenlabs-settings";
import {
  generateMusicWithDetailedStream,
  type MusicServiceEnvironment,
} from "./music-service";
import { ElevenLabsCredentialStore } from "./elevenlabs-credential-store";

type GenerateMusic = typeof generateMusicWithDetailedStream;

export interface ElevenLabsSettingsServiceDeps {
  env?: MusicServiceEnvironment;
  generateMusic?: GenerateMusic;
}

export class ElevenLabsSettingsService {
  constructor(
    private readonly credentialStore: ElevenLabsCredentialStore,
    private readonly deps: ElevenLabsSettingsServiceDeps = {},
  ) {}

  async getStatus(): Promise<ElevenLabsSettingsStatus> {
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

  async setApiKey(input: unknown): Promise<ElevenLabsSettingsStatus> {
    const apiKey = elevenLabsApiKeySchema.parse(input);
    await this.credentialStore.set(apiKey);
    return this.getStatus();
  }

  async removeApiKey(): Promise<ElevenLabsSettingsStatus> {
    await this.credentialStore.remove();
    return this.getStatus();
  }

  async resolveApiKey(): Promise<string> {
    const storedKey = await this.credentialStore.get();
    if (storedKey) return storedKey;

    const environmentKey = this.getEnvironmentKey();
    if (environmentKey) return environmentKey;
    throw new MusicNotConfiguredError();
  }

  async testConnection(): Promise<ElevenLabsConnectionTestResult> {
    const apiKey = await this.resolveApiKey();
    const runGeneration = this.deps.generateMusic ?? generateMusicWithDetailedStream;
    await runGeneration(
      {
        prompt:
          "A minimal warm ambient synthesizer pad with a clean ending.",
        musicLengthMs: 3_000,
        projectGeneration: 0,
        requestId: "00000000-0000-4000-8000-000000000099",
      },
      { env: { ELEVENLABS_API_KEY: apiKey } },
    );
    return { ok: true };
  }

  private getEnvironmentKey(): string | null {
    const value =
      this.deps.env?.ELEVENLABS_API_KEY ??
      process.env.ELEVENLABS_API_KEY;
    const trimmed = value?.trim();
    return trimmed || null;
  }
}
