import {
  DEFAULT_MUSIC_PROVIDER_ID,
  type MusicProviderId,
} from "@composer/desktop/shared/music-provider";

import type { ElevenLabsSettingsService } from "../elevenlabs-settings-service";
import type { GeminiSettingsService } from "../gemini-settings-service";
import type { MusicFinetuneSelectionService } from "../music-finetune-selection-service";
import { ElevenLabsMusicProvider } from "./elevenlabs-music-provider";
import { LyriaMusicProvider } from "./lyria-music-provider";
import type { MusicAudioProvider } from "./music-audio-provider";

export type MusicProviderRegistryDeps = {
  elevenLabsSettings: ElevenLabsSettingsService;
  finetuneSelection: MusicFinetuneSelectionService;
  geminiSettings?: GeminiSettingsService;
  /**
   * Active provider id. Defaults to ElevenLabs.
   */
  activeProviderId?: MusicProviderId;
};

export class MusicProviderRegistry {
  private readonly providers: Map<MusicProviderId, MusicAudioProvider>;
  private activeProviderId: MusicProviderId;

  constructor(deps: MusicProviderRegistryDeps) {
    const elevenlabs = new ElevenLabsMusicProvider({
      settings: deps.elevenLabsSettings,
      finetuneSelection: deps.finetuneSelection,
    });
    this.providers = new Map<MusicProviderId, MusicAudioProvider>([
      ["elevenlabs", elevenlabs],
    ]);
    if (deps.geminiSettings) {
      this.providers.set(
        "lyria",
        new LyriaMusicProvider({ settings: deps.geminiSettings }),
      );
    }
    this.activeProviderId = deps.activeProviderId ?? DEFAULT_MUSIC_PROVIDER_ID;
    if (!this.providers.has(this.activeProviderId)) {
      this.activeProviderId = DEFAULT_MUSIC_PROVIDER_ID;
    }
  }

  getActive(): MusicAudioProvider {
    const provider = this.providers.get(this.activeProviderId);
    if (!provider) {
      throw new Error(
        `Music provider "${this.activeProviderId}" is not registered.`,
      );
    }
    return provider;
  }

  getActiveProviderId(): MusicProviderId {
    return this.activeProviderId;
  }

  list(): readonly MusicAudioProvider[] {
    return [...this.providers.values()];
  }

  setActiveProviderId(providerId: MusicProviderId): void {
    if (!this.providers.has(providerId)) {
      throw new Error(`Music provider "${providerId}" is not registered.`);
    }
    this.activeProviderId = providerId;
  }
}

export function createMusicProviderRegistry(
  deps: MusicProviderRegistryDeps,
): MusicProviderRegistry {
  return new MusicProviderRegistry(deps);
}
