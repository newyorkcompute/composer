import type { AudioClip } from "@composer/song";

/** MP3 frame padding tolerance when comparing returned stem lengths. */

const STEM_SEPARATION_DURATION_TOLERANCE_BEATS = 0.75;

export function computeRequiredStemCoverageBeats(
  sourceClip: Pick<
    AudioClip,
    "sourceOffsetBeats" | "durationBeats" | "loopLengthBeats" | "reversedFromBeats"
  >,
): number {
  const sourceOffsetBeats = sourceClip.sourceOffsetBeats;
  if (sourceClip.reversedFromBeats !== undefined) {
    return sourceClip.reversedFromBeats - sourceOffsetBeats;
  }
  return sourceOffsetBeats + (sourceClip.loopLengthBeats ?? sourceClip.durationBeats);
}

export type StemDurationValidationResult =
  | { ok: true }
  | { ok: false; message: string };

export function validateStemSeparationDurations(input: {
  requiredCoverageBeats: number;
  stemDurationBeats: readonly number[];
}): StemDurationValidationResult {
  if (input.stemDurationBeats.length === 0) {
    return { ok: false, message: "Stem separation returned no audio to validate." };
  }

  const minRequired = input.requiredCoverageBeats - STEM_SEPARATION_DURATION_TOLERANCE_BEATS;
  for (const [index, durationBeats] of input.stemDurationBeats.entries()) {
    if (!Number.isFinite(durationBeats) || durationBeats <= 0) {
      return {
        ok: false,
        message: `Stem ${index + 1} has invalid decoded duration metadata.`,
      };
    }
    if (durationBeats < minRequired) {
      return {
        ok: false,
        message:
          "A returned stem is shorter than the selected clip's visible source window. Try separating the full source asset or trimming less aggressively.",
      };
    }
  }

  const shortest = Math.min(...input.stemDurationBeats);
  const longest = Math.max(...input.stemDurationBeats);
  if (longest - shortest > STEM_SEPARATION_DURATION_TOLERANCE_BEATS) {
    return {
      ok: false,
      message:
        "Returned stems disagree on duration beyond MP3 padding tolerance. The provider response may be incomplete.",
    };
  }

  return { ok: true };
}
