import { generateAceMusic } from "@composer/ai-music/ace-music";
import { addMurekaPart, generateMurekaMusic } from "@composer/ai-music/mureka";
import {
  DEFAULT_MUSIC_PROVIDER_ID,
  musicProviderFor,
  MUSIC_PROVIDER_PREFERENCE,
  type MusicProviderCapability,
  type MusicProviderId,
  type MusicProviderStatus,
} from "@composer/ai-music/music-provider";
import type { ReportSpend } from "@composer/desktop/shared/session-cost";

import type { Codex } from "../codex/codex";
import type { AceMusicSettingsService } from "../ace-music-settings-service";
import type { MurekaSettingsService } from "../mureka-settings-service";
import type { ComposerCredits } from "../composer-credits";
import type { ElevenLabsSettingsService } from "../elevenlabs-settings-service";
import type { GeminiSettingsService } from "../gemini-settings-service";
import type { MusicFinetuneSelectionService } from "../music-finetune-selection-service";
import type { CountUsage } from "../reports";
import type { ProviderSelectionStore } from "../provider-selection-store";
import { countMusic } from "./count-music";
import { ElevenLabsMusicProvider, elevenLabsOnCredits } from "./elevenlabs-music-provider";
import { LyriaMusicProvider } from "./lyria-music-provider";
import type { MusicAudioProvider } from "./music-audio-provider";
import { WholeSongProvider } from "./whole-song-provider";

export type MusicProviderRegistryDeps = {
  elevenLabsSettings: ElevenLabsSettingsService;
  geminiSettings: GeminiSettingsService;
  aceMusicSettings: AceMusicSettingsService;
  murekaSettings: MurekaSettingsService;
  codex: Pick<Codex, "getStatus" | "sound">;
  finetuneSelection: MusicFinetuneSelectionService;
  selection: Pick<ProviderSelectionStore<MusicProviderId>, "get" | "set">;
  credits?: Pick<ComposerCredits, "activeClient" | "elevenLabsClient">;
  onSpend?: ReportSpend;
  count?: CountUsage;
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
        credits: deps.credits,
        onSpend: deps.onSpend,
      }),
      lyria: new LyriaMusicProvider({
        settings: deps.geminiSettings,
        credits: deps.credits,
        onSpend: deps.onSpend,
      }),
      acemusic: new WholeSongProvider({
        id: "acemusic",
        generate: generateAceMusic,
        settings: deps.aceMusicSettings,
        onSpend: deps.onSpend,
      }),
      mureka: new WholeSongProvider({
        id: "mureka",
        generate: generateMurekaMusic,
        addPart: ({ mix, ...request }, deps) =>
          addMurekaPart({ ...request, mix: { data: mix, type: "audio/mp4" } }, deps),
        settings: deps.murekaSettings,
        onSpend: deps.onSpend,
      }),
      codex: new WholeSongProvider({
        id: "codex",
        generate: (request, songDeps) => deps.codex.sound.generate(request, songDeps),
      }),
    };
  }

  /**
   * The provider that does a job. When none can, the active one is returned and
   * says so itself. `madeBy` goes first if it has a key, since a service knows its
   * own songs and can continue them without an upload.
   */
  async getFor(
    capability: MusicProviderCapability,
    madeBy?: MusicProviderId,
  ): Promise<MusicAudioProvider> {
    const saved = await this.getStatus();
    const status =
      madeBy && saved.configuredProviderIds.includes(madeBy)
        ? { ...saved, activeProviderId: madeBy }
        : saved;
    return this.get(musicProviderFor(status, capability) ?? status.activeProviderId);
  }

  get(id: MusicProviderId): MusicAudioProvider {
    const provider = this.providers[id];
    return this.deps.count ? countMusic(provider, this.deps.count) : provider;
  }

  async getStatus(): Promise<MusicProviderStatus> {
    const { elevenLabsSettings: settings, credits } = this.deps;
    const [chosen, isUsable, onCredits, creditsPay] = await Promise.all([
      this.deps.selection.get(),
      Promise.all(MUSIC_PROVIDER_PREFERENCE.map((id) => this.isUsable(id))),
      elevenLabsOnCredits({ settings, credits }),
      credits?.activeClient(),
    ]);
    const configuredProviderIds = MUSIC_PROVIDER_PREFERENCE.filter(
      (id, index) => isUsable[index] || (id === "elevenlabs" && onCredits),
    );
    // Our server can stop offering ElevenLabs. Credits then pay for Lyria until it is back.
    const isGone = chosen === "elevenlabs" && creditsPay && !configuredProviderIds.includes(chosen);
    return {
      activeProviderId:
        (isGone ? undefined : chosen) ?? configuredProviderIds[0] ?? DEFAULT_MUSIC_PROVIDER_ID,
      configuredProviderIds,
      ...(onCredits && { newSongsOnlyIds: ["elevenlabs"] as const }),
    };
  }

  async select(providerId: MusicProviderId): Promise<void> {
    await this.deps.selection.set(providerId);
  }

  /** A saved key that can't be read counts as none, so it can't block the others. */
  private async isUsable(providerId: MusicProviderId): Promise<boolean> {
    if (providerId === "lyria" && (await this.deps.credits?.activeClient())) return true;
    const settings = {
      elevenlabs: this.deps.elevenLabsSettings,
      lyria: this.deps.geminiSettings,
      acemusic: this.deps.aceMusicSettings,
      mureka: this.deps.murekaSettings,
      codex: this.deps.codex,
    }[providerId];
    try {
      return (await settings.getStatus()).configured;
    } catch {
      return false;
    }
  }
}
