import {
  MAX_REFERENCE_CONDITIONING_OUTPUT_MS,
  MIN_REFERENCE_CONDITIONING_OUTPUT_MS,
} from "./music-reference-conditioning-constants";

export interface ReferenceConditioningBarRange {
  startBar: number;
  endBar: number;
}

export type ValidateReferenceConditioningOutputBarRangeErrorCode =
  | "invalid-bar-range"
  | "output-out-of-bounds";

export type ValidateReferenceConditioningOutputBarRangeResult =
  | { ok: true }
  | {
      ok: false;
      code: ValidateReferenceConditioningOutputBarRangeErrorCode;
      message: string;
    };

export function validateReferenceConditioningOutputBarRange(input: {
  barRange: ReferenceConditioningBarRange;
  projectLengthBars: number;
}): ValidateReferenceConditioningOutputBarRangeResult {
  const { startBar, endBar } = input.barRange;

  if (!Number.isFinite(startBar) || !Number.isFinite(endBar)) {
    return {
      ok: false,
      code: "invalid-bar-range",
      message: "Output bar range must use finite bar numbers.",
    };
  }

  if (!Number.isInteger(startBar) || !Number.isInteger(endBar)) {
    return {
      ok: false,
      code: "invalid-bar-range",
      message: "Output bar range must use whole bars.",
    };
  }

  if (startBar < 0) {
    return {
      ok: false,
      code: "invalid-bar-range",
      message: "Output bar range cannot start before the project timeline.",
    };
  }

  if (endBar <= startBar) {
    return {
      ok: false,
      code: "invalid-bar-range",
      message: "Output bar range must span at least one bar.",
    };
  }

  if (
    !Number.isFinite(input.projectLengthBars) ||
    input.projectLengthBars <= 0
  ) {
    return {
      ok: false,
      code: "output-out-of-bounds",
      message: "Project length is invalid.",
    };
  }

  if (endBar > input.projectLengthBars) {
    return {
      ok: false,
      code: "output-out-of-bounds",
      message: `Output bar range must end at or before bar ${input.projectLengthBars} (project end).`,
    };
  }

  return { ok: true };
}

export type ResolveReferenceConditioningOutputDurationErrorCode =
  | "invalid-bar-range"
  | "output-too-short"
  | "output-too-long";

export type ResolveReferenceConditioningOutputDurationResult =
  | { ok: true; durationMs: number }
  | {
      ok: false;
      code: ResolveReferenceConditioningOutputDurationErrorCode;
      message: string;
    };

export function resolveReferenceConditioningOutputDurationMs(input: {
  tempoBpm: number;
  beatsPerBar: number;
  barRange: ReferenceConditioningBarRange;
}): ResolveReferenceConditioningOutputDurationResult {
  if (!Number.isFinite(input.tempoBpm) || input.tempoBpm <= 0) {
    return {
      ok: false,
      code: "invalid-bar-range",
      message: "Project tempo is invalid.",
    };
  }

  const barCount = input.barRange.endBar - input.barRange.startBar;
  if (barCount <= 0) {
    return {
      ok: false,
      code: "invalid-bar-range",
      message: "Output bar range must span at least one bar.",
    };
  }

  const durationMs = Math.round(
    (barCount * input.beatsPerBar * 60_000) / input.tempoBpm,
  );

  if (durationMs < MIN_REFERENCE_CONDITIONING_OUTPUT_MS) {
    return {
      ok: false,
      code: "output-too-short",
      message: `Output bar range must cover at least ${MIN_REFERENCE_CONDITIONING_OUTPUT_MS / 1000} seconds of audio.`,
    };
  }

  if (durationMs > MAX_REFERENCE_CONDITIONING_OUTPUT_MS) {
    return {
      ok: false,
      code: "output-too-long",
      message: `Output bar range must cover at most ${MAX_REFERENCE_CONDITIONING_OUTPUT_MS / 1000} seconds of audio.`,
    };
  }

  return { ok: true, durationMs };
}
