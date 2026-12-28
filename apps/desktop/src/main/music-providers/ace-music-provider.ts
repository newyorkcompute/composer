import { generateAceMusic } from "@composer/ai-music/ace-music";
import {
  ACE_MUSIC_PROVIDER_CAPABILITIES,
  musicUsd,
  type MusicProviderCapability,
} from "@composer/ai-music/music-provider";
import type { MusicGenerationRequest } from "@composer/ai-music/music-generation-schema";
import type { MusicGenerationResult } from "@composer/ai-music/result";
import type { ReportSpend } from "@composer/desktop/shared/session-cost";

import type { AceMusicSettingsService } from "../ace-music-settings-service";
import {
  MusicCapabilityUnsupportedError,
  type MusicAudioProvider,
  type MusicProviderSession,
} from "./music-audio-provider";

export type AceMusicProviderDeps = {
  settings: Pick<AceMusicSettingsService, "resolveApiKey">;
  onSpend?: ReportSpend;
};

/** Writes whole songs. It can't change or add to one. */
export class AceMusicProvider implements MusicAudioProvider {
  readonly id = "acemusic" as const;
  readonly capabilities = ACE_MUSIC_PROVIDER_CAPABILITIES;

  constructor(private readonly deps: AceMusicProviderDeps) {}

  async generate(
    request: MusicGenerationRequest,
    { signal }: MusicProviderSession,
  ): Promise<MusicGenerationResult> {
    if (!("prompt" in request)) return this.refuse("compositionPlan");
    return generateAceMusic(request, {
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
