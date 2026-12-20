import {
  DEFAULT_MUSIC_PROVIDER_ID,
  type MusicProviderId,
} from "@composer/desktop/shared/music-provider";

import type { ElevenLabsSettingsService } from "../elevenlabs-settings-service";
import type { MusicFinetuneSelectionService } from "../music-finetune-selection-service";
import { ElevenLabsMusicProvider } from "./elevenlabs-music-provider";
import type { MusicAudioProvider } from "./music-audio-provider";

export type MusicProviderRegistryDeps = {
  elevenLabsSettings: ElevenLabsSettingsService;
  finetuneSelection: MusicFinetuneSelectionService;
  /**
   * Active provider id. Only `elevenlabs` is implemented; other ids throw until
   * a Lyria adapter is registered.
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
    this.providers = new Map([["elevenlabs", elevenlabs]]);
    this.activeProviderId = deps.activeProviderId ?? DEFAULT_MUSIC_PROVIDER_ID;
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

  list(): readonly MusicAudioProvider[] {
    return [...this.providers.values()];
  }

  /** Test / future Settings hook. */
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
