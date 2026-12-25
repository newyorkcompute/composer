import type { CompositionPlan } from "@composer/song/composition-plan";
import type { ConditioningReferenceStrength } from "@composer/song/music-generation-provenance";
import type { InpaintMillisecondRange } from "./music-inpaint-range";

export interface BuildReferenceConditioningPlanInput {
  songId: string;
  referenceRangeMs: InpaintMillisecondRange;
  outputDurationMs: number;
  generation: {
    text: string;
    positiveStyles: string[];
    negativeStyles?: string[];
    contextAdherence?: "low" | "medium" | "high";
  };
  conditionStrength: ConditioningReferenceStrength;
}

/**
 * Builds a single-chunk music_v2 plan with conditioning_ref on the generation
 * chunk so the reference influences the full output.
 */
export function buildReferenceConditioningCompositionPlan(
  input: BuildReferenceConditioningPlanInput,
): CompositionPlan {
  return {
    chunks: [
      {
        kind: "generation",
        text: input.generation.text,
        durationMs: input.outputDurationMs,
        positiveStyles: input.generation.positiveStyles,
        negativeStyles: input.generation.negativeStyles ?? [],
        ...(input.generation.contextAdherence
          ? { contextAdherence: input.generation.contextAdherence }
          : {}),
        conditioningRef: {
          songId: input.songId,
          rangeMs: input.referenceRangeMs,
        },
        conditionStrength: input.conditionStrength,
      },
    ],
  };
}
