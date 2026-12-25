import type { MusicGenerationResult } from "@composer/ai-music/result";
import { LYRIA_SONG_MIN_MS, LYRIA_SONG_MODEL_ID } from "@composer/ai-music/lyria-limits";
import {
  LYRIA_MUSIC_PROVIDER_CAPABILITIES,
} from "@composer/desktop/shared/music-provider";
import type {
  MusicGenerationRequest,
  MusicPlanRequest,
} from "@composer/desktop/shared/music-generation-schema";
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
} from "@composer/desktop/shared/music-layer-schema";
import type { MusicStemSeparationRequest } from "@composer/desktop/shared/music-stem-separation-schema";
import type { CompositionPlan } from "@composer/song/composition-plan";

import { MusicCancelledError, MusicGenerationError } from "@composer/ai-music/errors";

import type { GeminiSettingsService } from "../gemini-settings-service";
import {
  generateLyriaMusic,
  type LyriaGenerateInput,
} from "@composer/ai-music/lyria";
import { LyriaRequestError } from "@composer/ai-music/lyria-request-error";
import type {
  MusicInpaintOutcome,
  MusicReferenceConditioningOutcome,
  MusicStemSeparationOutcome,
} from "../music-service";
import {
  MusicCapabilityUnsupportedError,
  type MusicAudioProvider,
  type MusicProviderSession,
} from "./music-audio-provider";

export type LyriaMusicProviderDeps = {
  settings: GeminiSettingsService;
};

function formatMs(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

/**
 * Lyria takes whole-second ranges and can run slightly early or late. Composer
 * cuts the exact bars out of the result, so ask for a little more on each side.
 */
const EDIT_RANGE_PADDING_MS = 250;

function formatPaddedEditRange(range: { startMs: number; endMs: number }): string {
  const startMs =
    Math.floor((range.startMs - EDIT_RANGE_PADDING_MS) / 1000) * 1000;
  const endMs = Math.ceil((range.endMs + EDIT_RANGE_PADDING_MS) / 1000) * 1000;
  return `${formatMs(startMs)} and ${formatMs(endMs)}`;
}

/** This little left at either end of a file is its fade, not more of the song. */
const FILE_EDGE_MS = 2_000;

/** Worded like Google's examples: https://aistudio.google.com/docs/lyria-prompt-guide.md */
function extendInstruction({
  place,
  atMs,
  fileMs,
  addedMs,
}: MusicExtendRequest): string {
  const seconds = Math.ceil(addedMs / 1000);
  const keep = "Keep the tempo and leave the existing song unchanged";
  if (place === "start" && atMs <= FILE_EDGE_MS) {
    return `Add this as an intro of ${seconds} seconds before 0:00. ${keep} after it.`;
  }
  if (place === "end" && fileMs - atMs <= FILE_EDGE_MS) {
    return `Extend the song by ${seconds} seconds with this, carrying straight on from ${formatMs(atMs)}. ${keep} before it.`;
  }
  return `Insert this as a new ${seconds}-second section at ${formatMs(atMs)}. ${keep} before and after it.`;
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

  async generate(
    request: MusicGenerationRequest,
    session: MusicProviderSession,
  ): Promise<MusicGenerationResult> {
    if (!isPromptGenerationRequest(request)) {
      throw new MusicCapabilityUnsupportedError(this.id, "compositionPlan");
    }
    const apiKey = await this.deps.settings.resolveApiKey();
    return generateLyriaMusic(
      {
        requestId: request.requestId,
        prompt: request.prompt,
        musicLengthMs: request.musicLengthMs,
        forceInstrumental: request.forceInstrumental,
        lyrics: request.lyrics,
        generationMode: "prompt",
      },
      { apiKey, signal: session.signal },
    );
  }

  async inpaint(
    request: MusicInpaintRequest,
    session: MusicProviderSession,
  ): Promise<MusicInpaintOutcome> {
    const prompt = [
      request.replacement.text.trim(),
      `Between ${formatPaddedEditRange(request.replaceRangeMs)}, replace this section while keeping the rest of the song identical.`,
    ]
      .filter(Boolean)
      .join("\n");
    return this.editSong(
      request,
      session,
      {
        prompt,
        musicLengthMs:
          request.sourceWindowMs.endMs - request.sourceWindowMs.startMs,
      },
      "edit these bars",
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
    return this.editSong(
      request,
      session,
      {
        prompt: `${request.prompt.trim()}\n${extendInstruction(request)}`,
        musicLengthMs: fileMs + addedMs,
        lyrics: request.lyrics,
      },
      "make it longer",
    );
  }

  /** Continues Lyria's own version of a clip, or uploads the clip if there is none. */
  private async editSong(
    request: Pick<
      MusicInpaintRequest,
      | "requestId"
      | "assetPath"
      | "providerSongId"
      | "sourceModelId"
      | "sourceLyrics"
      | "confirmUploadCost"
    >,
    session: MusicProviderSession,
    edit: Pick<LyriaGenerateInput, "prompt" | "musicLengthMs" | "lyrics">,
    purpose: string,
  ): Promise<MusicInpaintOutcome> {
    const send = async (
      source: Pick<
        LyriaGenerateInput,
        "previousInteractionId" | "audioReference"
      >,
    ) =>
      generateLyriaMusic(
        {
          requestId: request.requestId,
          ...edit,
          sourceLyrics: request.sourceLyrics,
          forceInstrumental: false,
          ...source,
          generationMode: "inpaint",
          includeDurationHint: false,
        },
        {
          apiKey: await this.deps.settings.resolveApiKey(),
          signal: session.signal,
        },
      );

    const songId =
      request.sourceModelId === LYRIA_SONG_MODEL_ID
        ? request.providerSongId
        : undefined;
    if (songId) {
      try {
        return await send({ previousInteractionId: songId });
      } catch (error) {
        const expired =
          error instanceof LyriaRequestError && error.mayBeExpiredSession;
        if (!expired) throw error;
      }
    }

    if (!request.confirmUploadCost) {
      return {
        kind: MUSIC_INPAINT_CONFIRMATION_REQUIRED_KIND,
        message: songId
          ? `Google could not continue this song's editing session. It keeps one for 55 days at most, and less on a free plan. If the clip has vocals, Lyria can no longer edit it, because it rejects uploads that contain vocals. If it is instrumental, upload its audio to ${purpose} as a new paid request?`
          : `Lyria has no editing session for this clip, so it needs the clip's audio to ${purpose}. If the clip has vocals, Lyria cannot edit it, because it rejects uploads that contain vocals. If it is instrumental, upload its audio for this paid request?`,
        requiresUpload: true,
      };
    }
    if (!session.readAsset) {
      throw new MusicCapabilityUnsupportedError(this.id, "inpaint");
    }
    return send({
      audioReference: {
        bytes: await session.readAsset(request.assetPath, session.signal),
        mimeType: mimeTypeFromAssetPath(request.assetPath),
      },
    });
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
    const apiKey = await this.deps.settings.resolveApiKey();
    const musicLengthMs = Math.max(
      request.outputDurationMs,
      LYRIA_SONG_MIN_MS,
    );
    const prompt = [
      request.generation.text.trim(),
      `Using the tempo, groove, and palette of this instrumental reference between ${formatMs(referenceRangeMs.startMs)} and ${formatMs(referenceRangeMs.endMs)}, compose a new track.`,
    ]
      .filter(Boolean)
      .join("\n");

    return generateLyriaMusic(
      {
        requestId: request.requestId,
        prompt,
        musicLengthMs,
        forceInstrumental: request.forceInstrumental,
        audioReference: { bytes: wav, mimeType: "audio/wav" },
        generationMode: "referenceConditioning",
      },
      { apiKey, signal: session.signal },
    );
  }

  /**
   * Lyria only leaves the other instruments out reliably in a second step, so
   * this adds the part to the mix first and then asks for it on its own.
   */
  async addLayer(
    request: MusicLayerRequest,
    session: MusicProviderSession,
  ): Promise<MusicLayerResult> {
    const deps = {
      apiKey: await this.deps.settings.resolveApiKey(),
      signal: session.signal,
    };
    const shared = {
      requestId: request.requestId,
      musicLengthMs: request.durationMs,
      generationMode: "referenceConditioning",
      includeDurationHint: false,
    } as const;

    const { part, otherParts, voice } = request;

    const arrangement = await generateLyriaMusic(
      {
        ...shared,
        prompt: `Keep this instrumental recording intact on its exact timeline, unchanged, and add one new part: ${request.description}. ${request.tempoBpm} BPM, in the key of the recording. Start on the first beat and keep the same length and tempo. Add ${voice ? "no other instruments" : "nothing else"}.`,
        forceInstrumental: !voice,
        lyrics: voice?.lyrics,
        audioReference: { bytes: request.wav, mimeType: "audio/wav" },
      },
      deps,
    );
    const previousInteractionId = arrangement.metadata.providerSongId;
    if (!previousInteractionId) {
      throw new MusicGenerationError(
        "Lyria added the part but did not return a session to separate it from. Try again.",
      );
    }

    const solo = (prompt: string) =>
      generateLyriaMusic(
        { ...shared, prompt, forceInstrumental: false, previousInteractionId },
        deps,
      );
    const performance = voice
      ? "sung, same notes, words and timing"
      : "played, same notes and timing";
    try {
      const layer = await solo(
        `Output a solo stem of only the ${part} that was added in the previous version, exactly as it was ${performance}. Mute everything else completely: ${otherParts}. Do not add, change or recompose anything.`,
      ).catch((error: unknown) => {
        if (!(error instanceof LyriaRequestError && error.isCopyrightBlock)) {
          throw error;
        }
        return solo(
          `Remove ${otherParts} across the entire song, leaving only the ${part} unchanged. Those parts should be completely silent from start to finish. Do not add anything.`,
        );
      });
      // Only the first step returns the words.
      const lyrics = voice && arrangement.metadata.lyrics;
      return {
        arrangement: arrangement.audio,
        layer: layer.audio,
        generationSuccess: { ...layer.metadata, ...(lyrics && { lyrics }) },
      };
    } catch (error) {
      if (error instanceof MusicCancelledError) throw error;
      const reason = error instanceof Error ? ` ${error.message}` : "";
      throw new MusicGenerationError(
        `Lyria wrote the ${part} but could not return it on its own, so nothing was added. The first request may still be billed.${reason}`,
      );
    }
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

function mimeTypeFromAssetPath(
  assetPath: string,
): "audio/mpeg" | "audio/wav" {
  return assetPath.toLowerCase().endsWith(".wav") ? "audio/wav" : "audio/mpeg";
}
