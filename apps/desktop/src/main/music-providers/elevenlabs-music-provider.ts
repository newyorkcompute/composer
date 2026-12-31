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
  type MusicProviderCapability,
} from "@composer/ai-music/music-provider";
import type { ReportSpend } from "@composer/desktop/shared/session-cost";
import type {
  MusicGenerationRequest,
  MusicPlanRequest,
} from "@composer/ai-music/music-generation-schema";
import type { MusicExtendRequest } from "@composer/desktop/shared/music-extend-schema";
import type { MusicInpaintRequest } from "@composer/desktop/shared/music-inpaint-schema";
import type { MusicReferenceConditioningRequest } from "@composer/desktop/shared/music-reference-conditioning-schema";
import type { MusicStemSeparationRequest } from "@composer/desktop/shared/music-stem-separation-schema";

import type { ComposerCredits } from "../composer-credits";
import type { ElevenLabsSettingsService } from "../elevenlabs-settings-service";
import type { MusicFinetuneSelectionService } from "../music-finetune-selection-service";
import {
  extendMusic,
  generateMusicWithReference,
  inpaintMusic,
  separateMusicStems,
  type MusicStemSeparationResult,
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
  credits?: Pick<ComposerCredits, "elevenLabsClient">;
  onSpend?: ReportSpend;
};

/** Composer's server, if it writes ElevenLabs songs for someone who has no key of their own. */
export async function elevenLabsOnCredits({
  settings,
  credits,
}: Pick<ElevenLabsMusicProviderDeps, "settings" | "credits">) {
  const server = (await credits?.elevenLabsClient()) ?? null;
  // A saved key that can't be read counts as none.
  const hasKey = server && (await settings.getStatus().catch(() => null))?.configured;
  return hasKey ? null : server;
}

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
      capability: MusicProviderCapability;
      includeFinetune?: boolean;
      includeProgress?: boolean;
      /** Length of a new song. Nothing else has a published price. */
      lengthMs?: number;
      isFree?: boolean;
    },
  ): Promise<ElevenLabsGenerateDeps> {
    if (await elevenLabsOnCredits(this.deps)) {
      throw new MusicCapabilityUnsupportedError(this.id, options.capability);
    }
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
    const server = await elevenLabsOnCredits(this.deps);
    if (server && "prompt" in request) {
      const { requestId, prompt, musicLengthMs, forceInstrumental, lyrics } = request;
      return server.elevenLabsSong({ requestId, prompt, musicLengthMs, forceInstrumental, lyrics }, session.signal);
    }
    const musicDeps = await this.buildServiceDeps(session, {
      capability: "compositionPlan" in request ? "compositionPlan" : "promptGenerate",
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
  ): Promise<MusicGenerationResult> {
    const musicDeps = await this.buildServiceDeps(session, { capability: "inpaint" });
    return inpaintMusic(withOwnSongId(request), {
      ...musicDeps,
      ...(session.readAsset ? { readAsset: session.readAsset } : {}),
    });
  }

  async extend(
    request: MusicExtendRequest,
    session: MusicProviderSession,
  ): Promise<MusicGenerationResult> {
    const musicDeps = await this.buildServiceDeps(session, { capability: "inpaint" });
    return extendMusic(withOwnSongId(request), {
      ...musicDeps,
      ...(session.readAsset ? { readAsset: session.readAsset } : {}),
    });
  }

  async generateWithReference(
    request: MusicReferenceConditioningRequest,
    session: MusicProviderSession,
  ): Promise<MusicGenerationResult> {
    const musicDeps = await this.buildServiceDeps(session, { capability: "referenceConditioning" });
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
  ): Promise<MusicStemSeparationResult> {
    const musicDeps = await this.buildServiceDeps(session, {
      capability: "stemSeparation",
      includeFinetune: false,
    });
    return separateMusicStems(request, {
      ...musicDeps,
      ...(session.readAsset ? { readAsset: session.readAsset } : {}),
    });
  }

  async draftPlan(request: MusicPlanRequest, session: MusicProviderSession) {
    const musicDeps = await this.buildServiceDeps(session, {
      capability: "compositionPlan",
      includeFinetune: false,
      isFree: true,
    });
    return draftElevenLabsPlan(request, musicDeps);
  }
}
