import {
  MAX_CONDITIONING_REFERENCE_RANGE_MS,
  MIN_CONDITIONING_REFERENCE_RANGE_MS,
  MAX_REFERENCE_CONDITIONING_OUTPUT_MS,
  MIN_REFERENCE_CONDITIONING_OUTPUT_MS,
} from "./music-reference-conditioning-constants";
import type { CompositionPlan } from "@composer/song/composition-plan";
import type { InpaintMillisecondRange } from "./music-inpaint-range";

export type ConditioningReferenceStrength = "low" | "medium" | "high" | "xhigh";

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

export class ReferenceConditioningPlanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReferenceConditioningPlanError";
  }
}

function clampMs(value: number): number {
  return Math.max(0, Math.floor(value));
}

/**
 * Builds a single-chunk music_v2 plan with conditioning_ref on the generation
 * chunk so the reference influences the full output.
 */
export function buildReferenceConditioningCompositionPlan(
  input: BuildReferenceConditioningPlanInput,
): CompositionPlan {
  const referenceStartMs = clampMs(input.referenceRangeMs.startMs);
  const referenceEndMs = clampMs(input.referenceRangeMs.endMs);
  const referenceDurationMs = referenceEndMs - referenceStartMs;
  const outputDurationMs = clampMs(input.outputDurationMs);

  if (referenceDurationMs < MIN_CONDITIONING_REFERENCE_RANGE_MS) {
    throw new ReferenceConditioningPlanError(
      `Reference range must be at least ${MIN_CONDITIONING_REFERENCE_RANGE_MS}ms.`,
    );
  }
  if (referenceDurationMs > MAX_CONDITIONING_REFERENCE_RANGE_MS) {
    throw new ReferenceConditioningPlanError(
      `Reference range must be at most ${MAX_CONDITIONING_REFERENCE_RANGE_MS}ms.`,
    );
  }
  if (outputDurationMs < MIN_REFERENCE_CONDITIONING_OUTPUT_MS) {
    throw new ReferenceConditioningPlanError(
      `Output duration must be at least ${MIN_REFERENCE_CONDITIONING_OUTPUT_MS}ms.`,
    );
  }
  if (outputDurationMs > MAX_REFERENCE_CONDITIONING_OUTPUT_MS) {
    throw new ReferenceConditioningPlanError(
      `Output duration must be at most ${MAX_REFERENCE_CONDITIONING_OUTPUT_MS}ms.`,
    );
  }

  return {
    chunks: [
      {
        kind: "generation",
        text: input.generation.text,
        durationMs: outputDurationMs,
        positiveStyles: input.generation.positiveStyles,
        negativeStyles: input.generation.negativeStyles ?? [],
        ...(input.generation.contextAdherence
          ? { contextAdherence: input.generation.contextAdherence }
          : {}),
        conditioningRef: {
          songId: input.songId,
          rangeMs: {
            startMs: referenceStartMs,
            endMs: referenceEndMs,
          },
        },
        conditionStrength: input.conditionStrength,
      },
    ],
  };
}
