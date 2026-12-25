import type {
  CompositionPlan,
  CompositionPlanAudioReferenceChunk,
} from "@composer/song/composition-plan";
import type { ConditioningReferenceStrength } from "@composer/song/music-generation-provenance";

import { composeElevenLabsPlan, type ElevenLabsComposeDeps } from "./elevenlabs";
import { MusicGenerationError } from "./errors";
import type { MusicGenerationResult } from "./result";

type RangeMs = { startMs: number; endMs: number };

/** Shortest piece of a song that a plan can reuse. */
const MIN_REUSED_MS = 50;

/** Most styles ElevenLabs takes in one list of a plan section. */
const MAX_PLAN_STYLES = 50;

type NewPart = {
  text: string;
  positiveStyles: string[];
  negativeStyles?: string[];
  /** How closely the new part follows the music around it. */
  contextAdherence?: "low" | "medium" | "high";
};

function newPartChunk(part: NewPart, durationMs: number) {
  return {
    kind: "generation" as const,
    text: part.text,
    durationMs,
    positiveStyles: part.positiveStyles,
    negativeStyles: part.negativeStyles ?? [],
    ...(part.contextAdherence ? { contextAdherence: part.contextAdherence } : {}),
  };
}

function reusedChunks(
  songId: string,
  startMs: number,
  endMs: number,
): CompositionPlanAudioReferenceChunk[] {
  if (endMs === startMs) return [];
  if (endMs - startMs < MIN_REUSED_MS) {
    throw new MusicGenerationError(
      "The audio next to the new part is too short to keep unchanged.",
    );
  }
  return [{ kind: "audioReference", songId, rangeMs: { startMs, endMs } }];
}

export type ElevenLabsReplaceInput = {
  requestId: string;
  /** From `uploadElevenLabsSong`, or `metadata.providerSongId` of a song it made. */
  songId: string;
  /** The part of the song to return. */
  windowMs: RangeMs;
  /** The part to replace: 3 seconds to 2 minutes, inside `windowMs`. */
  rangeMs: RangeMs;
  replacement: NewPart & { durationMs?: number };
};

export function buildReplacePlan({
  songId,
  windowMs,
  rangeMs,
  replacement,
}: Omit<ElevenLabsReplaceInput, "requestId">): CompositionPlan {
  return {
    chunks: [
      ...reusedChunks(songId, windowMs.startMs, rangeMs.startMs),
      newPartChunk(replacement, replacement.durationMs ?? rangeMs.endMs - rangeMs.startMs),
      ...reusedChunks(songId, rangeMs.endMs, windowMs.endMs),
    ],
  };
}

/** Returns part of a song with one section replaced. The rest can differ slightly from the original. */
export function replaceElevenLabsSection(
  { requestId, ...input }: ElevenLabsReplaceInput,
  deps: ElevenLabsComposeDeps,
): Promise<MusicGenerationResult> {
  return composeElevenLabsPlan(
    {
      requestId,
      generationMode: "inpaint",
      compositionPlan: buildReplacePlan(input),
      sourceSongId: input.songId,
    },
    deps,
  );
}

export type ElevenLabsExtendInput = {
  requestId: string;
  songId: string;
  windowMs: RangeMs;
  /** Whether the new part goes before, inside or after `windowMs`. */
  place: "start" | "middle" | "end";
  /** Where in the song a part in the middle goes. */
  atMs: number;
  addedMs: number;
  prompt: string;
  lyrics?: string;
};

export function buildExtendPlan({
  songId,
  windowMs,
  place,
  atMs,
  addedMs,
  prompt,
  lyrics,
}: Omit<ElevenLabsExtendInput, "requestId">): CompositionPlan {
  const text = lyrics ? `${prompt}\n${lyrics}` : prompt;
  return {
    chunks: [
      ...(place === "start" ? [] : reusedChunks(songId, windowMs.startMs, atMs)),
      newPartChunk({ text, positiveStyles: [] }, addedMs),
      ...(place === "end" ? [] : reusedChunks(songId, atMs, windowMs.endMs)),
    ],
  };
}

/** Returns part of a song with a new part before, inside or after it. */
export function extendElevenLabsSong(
  { requestId, ...input }: ElevenLabsExtendInput,
  deps: ElevenLabsComposeDeps,
): Promise<MusicGenerationResult> {
  return composeElevenLabsPlan(
    {
      requestId,
      generationMode: "inpaint",
      compositionPlan: buildExtendPlan(input),
      sourceSongId: input.songId,
    },
    deps,
  );
}

export type ElevenLabsReferenceInput = {
  requestId: string;
  songId: string;
  /** The part of the song to follow, up to 30 seconds. */
  rangeMs: RangeMs;
  musicLengthMs: number;
  part: NewPart;
  strength: ConditioningReferenceStrength;
  forceInstrumental?: boolean;
};

export function buildReferencePlan({
  songId,
  rangeMs,
  musicLengthMs,
  part,
  strength,
  forceInstrumental,
}: Omit<ElevenLabsReferenceInput, "requestId">): CompositionPlan {
  // A plan has no instrumental switch, so vocals are named as a style to avoid.
  const negativeStyles = forceInstrumental
    ? ["vocals", ...(part.negativeStyles ?? []).slice(0, MAX_PLAN_STYLES - 1)]
    : part.negativeStyles;
  return {
    chunks: [
      {
        ...newPartChunk({ ...part, negativeStyles }, musicLengthMs),
        conditioningRef: { songId, rangeMs },
        conditionStrength: strength,
      },
    ],
  };
}

/** Writes new music that follows the sound of part of a song. */
export function followElevenLabsReference(
  { requestId, ...input }: ElevenLabsReferenceInput,
  deps: ElevenLabsComposeDeps,
): Promise<MusicGenerationResult> {
  return composeElevenLabsPlan(
    {
      requestId,
      generationMode: "referenceConditioning",
      compositionPlan: buildReferencePlan(input),
      sourceSongId: input.songId,
    },
    deps,
  );
}
