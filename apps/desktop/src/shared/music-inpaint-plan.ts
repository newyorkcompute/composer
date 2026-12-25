import { MusicGenerationError } from "@composer/ai-music/errors";
import { MIN_AUDIO_REFERENCE_RANGE_MS } from "./music-inpaint-constants";
import type {
  CompositionPlan,
  CompositionPlanAudioReferenceChunk,
} from "@composer/song/composition-plan";
import type { MusicExtendRequest } from "./music-extend-schema";
import type { InpaintMillisecondRange } from "./music-inpaint-range";

export interface BuildInpaintPlanInput {
  songId: string;
  sourceWindowMs: InpaintMillisecondRange;
  replaceRangeMs: InpaintMillisecondRange;
  generationChunk: {
    text: string;
    positiveStyles: string[];
    negativeStyles?: string[];
    contextAdherence?: "low" | "medium" | "high";
    durationMs?: number;
  };
}

function referenceChunk(
  songId: string,
  startMs: number,
  endMs: number,
): CompositionPlanAudioReferenceChunk {
  if (endMs - startMs < MIN_AUDIO_REFERENCE_RANGE_MS) {
    throw new MusicGenerationError(
      "The audio next to the new part is too short to keep unchanged.",
    );
  }
  return { kind: "audioReference", songId, rangeMs: { startMs, endMs } };
}

/**
 * Builds a music_v2 inpainting plan: optional prefix/suffix audio-reference
 * chunks around a single generation chunk within the clip source window.
 */
export function buildInpaintCompositionPlan(
  input: BuildInpaintPlanInput,
): CompositionPlan {
  const { startMs: windowStartMs, endMs: windowEndMs } = input.sourceWindowMs;
  const { startMs: replaceStartMs, endMs: replaceEndMs } = input.replaceRangeMs;
  const chunks: CompositionPlan["chunks"] = [];

  if (replaceStartMs > windowStartMs) {
    chunks.push(referenceChunk(input.songId, windowStartMs, replaceStartMs));
  }

  chunks.push({
    kind: "generation",
    text: input.generationChunk.text,
    durationMs: input.generationChunk.durationMs ?? replaceEndMs - replaceStartMs,
    positiveStyles: input.generationChunk.positiveStyles,
    negativeStyles: input.generationChunk.negativeStyles ?? [],
    ...(input.generationChunk.contextAdherence
      ? { contextAdherence: input.generationChunk.contextAdherence }
      : {}),
  });

  if (replaceEndMs < windowEndMs) {
    chunks.push(referenceChunk(input.songId, replaceEndMs, windowEndMs));
  }

  return { chunks };
}

/** Builds a plan that keeps the clip's audio and writes a new part before, inside or after it. */
export function buildExtendCompositionPlan(
  songId: string,
  request: Pick<
    MusicExtendRequest,
    "place" | "atMs" | "sourceWindowMs" | "addedMs" | "prompt" | "lyrics"
  >,
): CompositionPlan {
  const { place, atMs, sourceWindowMs, prompt, lyrics } = request;
  const added: CompositionPlan["chunks"][number] = {
    kind: "generation",
    text: lyrics ? `${prompt}\n${lyrics}` : prompt,
    durationMs: request.addedMs,
    positiveStyles: [],
    negativeStyles: [],
  };
  return {
    chunks: [
      ...(place === "start" ? [] : [referenceChunk(songId, sourceWindowMs.startMs, atMs)]),
      added,
      ...(place === "end" ? [] : [referenceChunk(songId, atMs, sourceWindowMs.endMs)]),
    ],
  };
}
