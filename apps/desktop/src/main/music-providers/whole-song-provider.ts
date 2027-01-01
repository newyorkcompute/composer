import {
  MUSIC_PROVIDER_CAPABILITIES,
  musicUsd,
  type MusicProviderCapabilities,
  type MusicProviderCapability,
} from "@composer/ai-music/music-provider";
import type { MusicGenerationRequest } from "@composer/ai-music/music-generation-schema";
import type { MusicGenerationResult } from "@composer/ai-music/result";
import type { SongTaskDeps } from "@composer/ai-music/song-task";
import type { ReportSpend } from "@composer/desktop/shared/session-cost";

import type { ApiKeySettingsService } from "../api-key-settings-service";
import {
  MusicCapabilityUnsupportedError,
  type MusicAudioProvider,
  type MusicProviderSession,
} from "./music-audio-provider";

type PromptRequest = Extract<MusicGenerationRequest, { prompt: string }>;

export interface WholeSongProviderDeps {
  id: "acemusic" | "mureka";
  generate: (request: PromptRequest, deps: SongTaskDeps) => Promise<MusicGenerationResult>;
  settings: Pick<ApiKeySettingsService, "resolveApiKey">;
  onSpend?: ReportSpend;
}

/** A service that only writes whole songs. It can't change or add to one. */
export class WholeSongProvider implements MusicAudioProvider {
  readonly id: WholeSongProviderDeps["id"];
  readonly capabilities: MusicProviderCapabilities;

  constructor(private readonly deps: WholeSongProviderDeps) {
    this.id = deps.id;
    this.capabilities = MUSIC_PROVIDER_CAPABILITIES[deps.id];
  }

  async generate(
    request: MusicGenerationRequest,
    { signal }: MusicProviderSession,
  ): Promise<MusicGenerationResult> {
    if (!("prompt" in request)) return this.refuse("compositionPlan");
    return this.deps.generate(request, {
      apiKey: await this.deps.settings.resolveApiKey(),
      signal,
      onCharge: () => this.deps.onSpend?.({ kind: "music", usd: musicUsd(this.id) }),
    });
  }

  inpaint = () => this.refuse("inpaint");
  extend = () => this.refuse("inpaint");
  generateWithReference = () => this.refuse("referenceConditioning");
  addLayer = () => this.refuse("addLayer");
  separateStems = () => this.refuse("stemSeparation");
  draftPlan = () => this.refuse("compositionPlan");

  private async refuse(capability: MusicProviderCapability): Promise<never> {
    throw new MusicCapabilityUnsupportedError(this.id, capability);
  }
}
