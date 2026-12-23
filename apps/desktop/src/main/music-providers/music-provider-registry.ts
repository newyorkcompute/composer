import {
  DEFAULT_MUSIC_PROVIDER_ID,
  MUSIC_PROVIDER_PREFERENCE,
  type MusicProviderId,
} from "@composer/desktop/shared/music-provider";

import type { ElevenLabsSettingsService } from "../elevenlabs-settings-service";
import type { GeminiSettingsService } from "../gemini-settings-service";
import type { MusicFinetuneSelectionService } from "../music-finetune-selection-service";
import type { ProviderSelectionStore } from "../provider-selection-store";
import { ElevenLabsMusicProvider } from "./elevenlabs-music-provider";
import { LyriaMusicProvider } from "./lyria-music-provider";
import type { MusicAudioProvider } from "./music-audio-provider";

export type MusicProviderRegistryDeps = {
  elevenLabsSettings: ElevenLabsSettingsService;
  geminiSettings: GeminiSettingsService;
  finetuneSelection: MusicFinetuneSelectionService;
  selection: Pick<ProviderSelectionStore<MusicProviderId>, "get" | "set">;
};

/**
 * Decides which service makes music. It checks on every request, so a key saved
 * while the app is open counts right away.
 */
export class MusicProviderRegistry {
  private readonly providers: Record<MusicProviderId, MusicAudioProvider>;

  constructor(private readonly deps: MusicProviderRegistryDeps) {
    this.providers = {
      elevenlabs: new ElevenLabsMusicProvider({
        settings: deps.elevenLabsSettings,
        finetuneSelection: deps.finetuneSelection,
      }),
      lyria: new LyriaMusicProvider({ settings: deps.geminiSettings }),
    };
  }

  async getActive(): Promise<MusicAudioProvider> {
    return this.providers[await this.getActiveProviderId()];
  }

  /** The provider the user picked, or else the preferred one that has a key. */
  async getActiveProviderId(): Promise<MusicProviderId> {
    const chosen = await this.deps.selection.get();
    if (chosen) return chosen;
    for (const providerId of MUSIC_PROVIDER_PREFERENCE) {
      if (await this.hasKey(providerId)) return providerId;
    }
    return DEFAULT_MUSIC_PROVIDER_ID;
  }

  async select(providerId: MusicProviderId): Promise<void> {
    await this.deps.selection.set(providerId);
  }

  /** A saved key that can't be read counts as none, so it can't block the other provider. */
  private async hasKey(providerId: MusicProviderId): Promise<boolean> {
    const settings =
      providerId === "lyria" ? this.deps.geminiSettings : this.deps.elevenLabsSettings;
    try {
      return (await settings.getStatus()).configured;
    } catch {
      return false;
    }
  }
}
