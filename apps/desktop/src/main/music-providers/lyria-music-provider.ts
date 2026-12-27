import { detectAudioSignature } from "@composer/desktop/shared/import-file-signatures";
import type { MusicGenerationResult } from "@composer/ai-music/result";
import { LYRIA_SONG_MODEL_ID } from "@composer/ai-music/lyria-limits";
import {
  LYRIA_MUSIC_PROVIDER_CAPABILITIES,
  musicUsd,
} from "@composer/ai-music/music-provider";
import type { ReportSpend } from "@composer/desktop/shared/session-cost";
import type {
  MusicGenerationRequest,
  MusicPlanRequest,
} from "@composer/ai-music/music-generation-schema";
import {
  MUSIC_INPAINT_CONFIRMATION_REQUIRED_KIND,
  type MusicInpaintRequest,
} from "@composer/desktop/shared/music-inpaint-schema";
import {
  MUSIC_REFERENCE_CONDITIONING_CONFIRMATION_REQUIRED_KIND,
  type MusicReferenceConditioningRequest,
} from "@composer/desktop/shared/music-reference-conditioning-schema";
import {
  MIN_EXTENSION_MS,
  type MusicExtendRequest,
} from "@composer/desktop/shared/music-extend-schema";
import type {
  MusicLayerRequest,
  MusicLayerResult,
} from "@composer/ai-music/music-layer-schema";
import type { MusicStemSeparationRequest } from "@composer/desktop/shared/music-stem-separation-schema";
import type { CompositionPlan } from "@composer/song/composition-plan";

import { MusicGenerationError } from "@composer/ai-music/errors";

import type { ComposerCredits } from "../composer-credits";
import type { GeminiSettingsService } from "../gemini-settings-service";
import { directLyria, type LyriaService } from "@composer/ai-music/lyria-service";
import {
  LyriaUploadNeededError,
  type LyriaSongSource,
} from "@composer/ai-music/lyria-song";
import type {
  MusicInpaintOutcome,
  MusicReferenceConditioningOutcome,
  MusicStemSeparationOutcome,
} from "../music-service";
import { fetchReportingSpend } from "./fetch-reporting-spend";
import {
  MusicCapabilityUnsupportedError,
  type MusicAudioProvider,
  type MusicProviderSession,
} from "./music-audio-provider";

export type LyriaMusicProviderDeps = {
  settings: GeminiSettingsService;
  credits?: Pick<ComposerCredits, "activeClient">;
  onSpend?: ReportSpend;
};

function formatMs(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

function isPromptGenerationRequest(
  request: MusicGenerationRequest,
): request is Extract<MusicGenerationRequest, { prompt: string }> {
  return "prompt" in request;
}

export class LyriaMusicProvider implements MusicAudioProvider {
  readonly id = "lyria" as const;
  readonly capabilities = LYRIA_MUSIC_PROVIDER_CAPABILITIES;

  constructor(private readonly deps: LyriaMusicProviderDeps) {}

  /** Lyria through Composer's server, or straight from Google with the user's own key. */
  private async lyria({ signal }: MusicProviderSession): Promise<LyriaService> {
    const server = await this.deps.credits?.activeClient();
    if (server) return server.lyria(signal);
    return directLyria({
      apiKey: await this.deps.settings.resolveApiKey(),
      signal,
      fetch: fetchReportingSpend(musicUsd(this.id), this.deps.onSpend),
    });
  }

  async generate(
    request: MusicGenerationRequest,
    session: MusicProviderSession,
  ): Promise<MusicGenerationResult> {
    if (!isPromptGenerationRequest(request)) {
      throw new MusicCapabilityUnsupportedError(this.id, "compositionPlan");
    }
    const lyria = await this.lyria(session);
    return lyria.generate({
      requestId: request.requestId,
      prompt: request.prompt,
      musicLengthMs: request.musicLengthMs,
      forceInstrumental: request.forceInstrumental,
      lyrics: request.lyrics,
    });
  }

  async inpaint(
    request: MusicInpaintRequest,
    session: MusicProviderSession,
  ): Promise<MusicInpaintOutcome> {
    const lyria = await this.lyria(session);
    return this.editSong(request, session, "edit these bars", (song) =>
      lyria.replaceSection({
        requestId: request.requestId,
        song,
        musicLengthMs:
          request.sourceWindowMs.endMs - request.sourceWindowMs.startMs,
        rangeMs: request.replaceRangeMs,
        prompt: request.replacement.text,
      }),
    );
  }

  async extend(
    request: MusicExtendRequest,
    session: MusicProviderSession,
  ): Promise<MusicInpaintOutcome> {
    const { fileMs, addedMs } = request;
    const { maxMs } = this.capabilities.duration;
    if (fileMs + addedMs > maxMs) {
      const roomSeconds = Math.floor((maxMs - fileMs) / 1000);
      throw new MusicGenerationError(
        `Lyria makes songs of up to ${maxMs / 60_000} minutes, and this clip's audio is ${formatMs(fileMs)} long. ${
          roomSeconds * 1000 >= MIN_EXTENSION_MS
            ? `It can add up to ${roomSeconds} seconds.`
            : "It cannot add more to it."
        }`,
      );
    }
    const lyria = await this.lyria(session);
    return this.editSong(request, session, "make it longer", (song) =>
      lyria.extend({
        requestId: request.requestId,
        song,
        songMs: fileMs,
        addedMs,
        place: request.place,
        atMs: request.atMs,
        prompt: request.prompt,
        lyrics: request.lyrics,
      }),
    );
  }

  /** Asks before the clip's audio is uploaded, which is a new paid request. */
  private async editSong(
    request: Pick<
      MusicInpaintRequest,
      | "assetPath"
      | "providerSongId"
      | "sourceModelId"
      | "sourceLyrics"
      | "confirmUploadCost"
    >,
    { readAsset, signal }: MusicProviderSession,
    purpose: string,
    edit: (song: LyriaSongSource) => Promise<MusicGenerationResult>,
  ): Promise<MusicInpaintOutcome> {
    const { assetPath } = request;
    const readAudio = async () => {
      if (!readAsset) {
        throw new MusicCapabilityUnsupportedError(this.id, "inpaint");
      }
      const bytes = await readAsset(assetPath, signal);
      return { bytes, mimeType: lyriaMimeType(bytes) };
    };
    try {
      return await edit({
        songId:
          request.sourceModelId === LYRIA_SONG_MODEL_ID
            ? request.providerSongId
            : undefined,
        lyrics: request.sourceLyrics,
        ...(request.confirmUploadCost && { readAudio }),
      });
    } catch (error) {
      if (!(error instanceof LyriaUploadNeededError)) throw error;
      return {
        kind: MUSIC_INPAINT_CONFIRMATION_REQUIRED_KIND,
        message: error.sessionExpired
          ? `Google could not continue this song's editing session. It keeps one for 55 days at most, and less on a free plan. If the clip has vocals, Lyria can no longer edit it, because it rejects uploads that contain vocals. If it is instrumental, upload its audio to ${purpose} as a new paid request?`
          : `Lyria has no editing session for this clip, so it needs the clip's audio to ${purpose}. If the clip has vocals, Lyria cannot edit it, because it rejects uploads that contain vocals. If it is instrumental, upload its audio for this paid request?`,
        requiresUpload: true,
      };
    }
  }

  async generateWithReference(
    request: MusicReferenceConditioningRequest,
    session: MusicProviderSession,
  ): Promise<MusicReferenceConditioningOutcome> {
    if (!request.confirmUploadCost) {
      return {
        kind: MUSIC_REFERENCE_CONDITIONING_CONFIRMATION_REQUIRED_KIND,
        message:
          "Lyria conditions on the selected clip audio. Continue to upload it for this paid request?",
        requiresUpload: true,
      };
    }
    if (!request.upload) {
      throw new MusicGenerationError(
        "The reference audio was not prepared for Lyria. Try again.",
      );
    }

    const { wav, referenceRangeMs } = request.upload;
    const lyria = await this.lyria(session);
    return lyria.followReference({
      requestId: request.requestId,
      prompt: request.generation.text,
      musicLengthMs: request.outputDurationMs,
      forceInstrumental: request.forceInstrumental,
      reference: { bytes: wav, mimeType: "audio/wav" },
      rangeMs: referenceRangeMs,
    });
  }

  async addLayer(
    request: MusicLayerRequest,
    session: MusicProviderSession,
  ): Promise<MusicLayerResult> {
    const { wav: mix, confirmUploadCost: _confirmed, ...rest } = request;
    const lyria = await this.lyria(session);
    const { arrangement, part, metadata } = await lyria.addPart({ ...rest, mix });
    return { arrangement, layer: part, generationSuccess: metadata };
  }

  async separateStems(
    _request: MusicStemSeparationRequest,
    _session: MusicProviderSession,
  ): Promise<MusicStemSeparationOutcome> {
    throw new MusicCapabilityUnsupportedError(this.id, "stemSeparation");
  }

  async draftPlan(
    _request: MusicPlanRequest,
    _session: MusicProviderSession,
  ): Promise<CompositionPlan> {
    throw new MusicCapabilityUnsupportedError(this.id, "compositionPlan");
  }
}

/** Files that Composer imports keep their format. An unknown one is most likely a plain MP3. */
function lyriaMimeType(bytes: Uint8Array) {
  const signature = detectAudioSignature(bytes) ?? "mp3";
  return `audio/${signature === "mp3" ? "mpeg" : signature}` as const;
}
