import {
  MIN_AUDIO_REFERENCE_RANGE_MS,
  MIN_INPAINT_REPLACEMENT_MS,
} from "./music-inpaint-constants";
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

export class InpaintPlanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InpaintPlanError";
  }
}

function clampMs(value: number): number {
  return Math.max(0, Math.floor(value));
}

function referenceChunk(
  songId: string,
  startMs: number,
  endMs: number,
): CompositionPlanAudioReferenceChunk {
  const start = clampMs(startMs);
  const end = clampMs(endMs);
  if (end - start < MIN_AUDIO_REFERENCE_RANGE_MS) {
    throw new InpaintPlanError(
      `Audio reference range must be at least ${MIN_AUDIO_REFERENCE_RANGE_MS}ms.`,
    );
  }
  return {
    kind: "audioReference",
    songId,
    rangeMs: { startMs: start, endMs: end },
  };
}

function assertNonzeroReferenceSlice(
  label: "prefix" | "suffix",
  startMs: number,
  endMs: number,
): void {
  const length = endMs - startMs;
  if (length > 0 && length < MIN_AUDIO_REFERENCE_RANGE_MS) {
    throw new InpaintPlanError(
      label === "prefix"
        ? "The audio before the selected range is too short to preserve unchanged."
        : "The audio after the selected range is too short to preserve unchanged.",
    );
  }
}

/**
 * Builds a music_v2 inpainting plan: optional prefix/suffix audio-reference
 * chunks around a single generation chunk within the clip source window.
 */
export function buildInpaintCompositionPlan(
  input: BuildInpaintPlanInput,
): CompositionPlan {
  const windowStartMs = clampMs(input.sourceWindowMs.startMs);
  const windowEndMs = clampMs(input.sourceWindowMs.endMs);
  const replaceStartMs = clampMs(input.replaceRangeMs.startMs);
  const replaceEndMs = clampMs(input.replaceRangeMs.endMs);
  const replacementDurationMs = replaceEndMs - replaceStartMs;

  if (windowEndMs <= windowStartMs) {
    throw new InpaintPlanError("Source window must have positive duration.");
  }
  if (replacementDurationMs < MIN_INPAINT_REPLACEMENT_MS) {
    throw new InpaintPlanError(
      `Replacement range must be at least ${MIN_INPAINT_REPLACEMENT_MS}ms.`,
    );
  }
  if (replaceStartMs < windowStartMs || replaceEndMs > windowEndMs) {
    throw new InpaintPlanError("Replacement range exceeds the clip source window.");
  }

  assertNonzeroReferenceSlice("prefix", windowStartMs, replaceStartMs);
  assertNonzeroReferenceSlice("suffix", replaceEndMs, windowEndMs);

  const chunks: CompositionPlan["chunks"] = [];

  if (replaceStartMs > windowStartMs) {
    chunks.push(referenceChunk(input.songId, windowStartMs, replaceStartMs));
  }

  chunks.push({
    kind: "generation",
    text: input.generationChunk.text,
    durationMs: input.generationChunk.durationMs ?? replacementDurationMs,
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
