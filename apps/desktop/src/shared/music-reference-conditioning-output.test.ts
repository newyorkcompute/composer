import { describe, expect, it } from "vitest";
import {
  MAX_REFERENCE_CONDITIONING_OUTPUT_MS,
  MIN_REFERENCE_CONDITIONING_OUTPUT_MS,
} from "./music-reference-conditioning-constants";
import {
  resolveReferenceConditioningOutputDurationMs,
  validateReferenceConditioningOutputBarRange,
} from "./music-reference-conditioning-output";

describe("validateReferenceConditioningOutputBarRange", () => {
  it("accepts output ending exactly at project length", () => {
    expect(
      validateReferenceConditioningOutputBarRange({
        barRange: { startBar: 46, endBar: 48 },
        projectLengthBars: 48,
      }),
    ).toEqual({ ok: true });
  });

  it("rejects output extending beyond project length", () => {
    const result = validateReferenceConditioningOutputBarRange({
      barRange: { startBar: 46, endBar: 49 },
      projectLengthBars: 48,
    });

    expect(result).toEqual({
      ok: false,
      code: "output-out-of-bounds",
      message:
        "Output bar range must end at or before bar 48 (project end).",
    });
  });

  it("rejects non-integer bar numbers", () => {
    const result = validateReferenceConditioningOutputBarRange({
      barRange: { startBar: 0, endBar: 1.5 },
      projectLengthBars: 48,
    });

    expect(result).toMatchObject({
      ok: false,
      code: "invalid-bar-range",
    });
  });
});

describe("resolveReferenceConditioningOutputDurationMs", () => {
  it("computes exact duration from bar range, tempo, and time signature", () => {
    const result = resolveReferenceConditioningOutputDurationMs({
      tempoBpm: 120,
      beatsPerBar: 4,
      barRange: { startBar: 2, endBar: 4 },
    });

    expect(result).toEqual({ ok: true, durationMs: 4000 });
  });

  it("accepts the minimum 3 second boundary", () => {
    const result = resolveReferenceConditioningOutputDurationMs({
      tempoBpm: 120,
      beatsPerBar: 4,
      barRange: { startBar: 0, endBar: 1.5 },
    });

    expect(result).toEqual({ ok: true, durationMs: MIN_REFERENCE_CONDITIONING_OUTPUT_MS });
  });

  it("accepts the maximum 120 second boundary", () => {
    const result = resolveReferenceConditioningOutputDurationMs({
      tempoBpm: 120,
      beatsPerBar: 4,
      barRange: { startBar: 0, endBar: 60 },
    });

    expect(result).toEqual({ ok: true, durationMs: MAX_REFERENCE_CONDITIONING_OUTPUT_MS });
  });

  it("rejects output shorter than 3 seconds", () => {
    const result = resolveReferenceConditioningOutputDurationMs({
      tempoBpm: 120,
      beatsPerBar: 4,
      barRange: { startBar: 0, endBar: 1 },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("output-too-short");
    }
  });

  it("rejects output longer than 120 seconds", () => {
    const result = resolveReferenceConditioningOutputDurationMs({
      tempoBpm: 120,
      beatsPerBar: 4,
      barRange: { startBar: 0, endBar: 61 },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("output-too-long");
    }
  });
});
