import {
  draftElevenLabsPlan,
  generateElevenLabsMusic,
  type ElevenLabsGenerateDeps,
} from "@composer/ai-music/elevenlabs";
import { getCompositionPlanTotalDurationMs } from "@composer/ai-music/elevenlabs-timeouts";
import type { MusicGenerationResult } from "@composer/ai-music/result";
import { lyriaMusicModelIdSchema } from "@composer/song/music-generation-provenance";
import { MAX_IMPORT_FILE_BYTES } from "@composer/desktop/shared/import-limits";
import {
  ELEVENLABS_MUSIC_PROVIDER_CAPABILITIES,
  musicUsd,
} from "@composer/desktop/shared/music-provider";
import type { ReportSpend } from "@composer/desktop/shared/session-cost";
import type {
  MusicGenerationRequest,
  MusicPlanRequest,
} from "@composer/desktop/shared/music-generation-schema";
import type { MusicExtendRequest } from "@composer/desktop/shared/music-extend-schema";
import type { MusicInpaintRequest } from "@composer/desktop/shared/music-inpaint-schema";
import type { MusicReferenceConditioningRequest } from "@composer/desktop/shared/music-reference-conditioning-schema";
import type { MusicStemSeparationRequest } from "@composer/desktop/shared/music-stem-separation-schema";

import type { ElevenLabsSettingsService } from "../elevenlabs-settings-service";
import type { MusicFinetuneSelectionService } from "../music-finetune-selection-service";
import {
  extendMusic,
  generateMusicWithReference,
  inpaintMusic,
  separateMusicStems,
  type MusicInpaintOutcome,
  type MusicReferenceConditioningOutcome,
  type MusicStemSeparationOutcome,
} from "../music-service";
import { fetchReportingSpend } from "./fetch-reporting-spend";
import {
  MusicCapabilityUnsupportedError,
  type MusicAudioProvider,
  MusicProviderSession,
} from "./music-audio-provider";

export type ElevenLabsMusicProviderDeps = {
  settings: ElevenLabsSettingsService;
  finetuneSelection: MusicFinetuneSelectionService;
  onSpend?: ReportSpend;
};

/** A clip made with Lyria carries an ID that ElevenLabs does not know. */
function withOwnSongId<
  T extends { providerSongId?: string; sourceModelId?: string },
>(request: T): T {
  return lyriaMusicModelIdSchema.safeParse(request.sourceModelId).success
    ? { ...request, providerSongId: undefined }
    : request;
}

export class ElevenLabsMusicProvider implements MusicAudioProvider {
  readonly id = "elevenlabs" as const;
  readonly capabilities = ELEVENLABS_MUSIC_PROVIDER_CAPABILITIES;

  constructor(private readonly deps: ElevenLabsMusicProviderDeps) {}

  private async buildServiceDeps(
    session: MusicProviderSession,
    options: {
      includeFinetune?: boolean;
      includeProgress?: boolean;
      /** Length of a new song. Nothing else has a published price. */
      lengthMs?: number;
      isFree?: boolean;
    } = {},
  ): Promise<ElevenLabsGenerateDeps> {
    const apiKey = await this.deps.settings.resolveApiKey();
    const includeFinetune = options.includeFinetune ?? true;
    const finetune = includeFinetune
      ? await this.deps.finetuneSelection.resolveForGeneration()
      : null;
    return {
      apiKey,
      signal: session.signal,
      finetune,
      ...(!options.isFree && {
        fetch: fetchReportingSpend(
          musicUsd(this.id, { lengthMs: options.lengthMs }),
          this.deps.onSpend,
        ),
      }),
      ...(options.includeProgress && session.onProgress
        ? { onProgress: session.onProgress }
        : {}),
    };
  }

  async generate(
    request: MusicGenerationRequest,
    session: MusicProviderSession,
  ): Promise<MusicGenerationResult> {
    const musicDeps = await this.buildServiceDeps(session, {
      includeProgress: true,
      lengthMs:
        "compositionPlan" in request
          ? getCompositionPlanTotalDurationMs(request.compositionPlan)
          : request.musicLengthMs,
    });
    return generateElevenLabsMusic(request, {
      ...musicDeps,
      maxAudioBytes: MAX_IMPORT_FILE_BYTES,
    });
  }

  async inpaint(
    request: MusicInpaintRequest,
    session: MusicProviderSession,
  ): Promise<MusicInpaintOutcome> {
    const musicDeps = await this.buildServiceDeps(session);
    return inpaintMusic(withOwnSongId(request), {
      ...musicDeps,
      ...(session.readAsset ? { readAsset: session.readAsset } : {}),
    });
  }

  async extend(
    request: MusicExtendRequest,
    session: MusicProviderSession,
  ): Promise<MusicInpaintOutcome> {
    const musicDeps = await this.buildServiceDeps(session);
    return extendMusic(withOwnSongId(request), {
      ...musicDeps,
      ...(session.readAsset ? { readAsset: session.readAsset } : {}),
    });
  }

  async generateWithReference(
    request: MusicReferenceConditioningRequest,
    session: MusicProviderSession,
  ): Promise<MusicReferenceConditioningOutcome> {
    const musicDeps = await this.buildServiceDeps(session);
    return generateMusicWithReference(withOwnSongId(request), {
      ...musicDeps,
      ...(session.readAsset ? { readAsset: session.readAsset } : {}),
    });
  }

  async addLayer(): Promise<never> {
    throw new MusicCapabilityUnsupportedError(this.id, "addLayer");
  }

  async separateStems(
    request: MusicStemSeparationRequest,
    session: MusicProviderSession,
  ): Promise<MusicStemSeparationOutcome> {
    const musicDeps = await this.buildServiceDeps(session, {
      includeFinetune: false,
    });
    return separateMusicStems(request, {
      ...musicDeps,
      ...(session.readAsset ? { readAsset: session.readAsset } : {}),
    });
  }

  async draftPlan(request: MusicPlanRequest, session: MusicProviderSession) {
    const musicDeps = await this.buildServiceDeps(session, {
      includeFinetune: false,
      isFree: true,
    });
    return draftElevenLabsPlan(request, musicDeps);
  }
}
