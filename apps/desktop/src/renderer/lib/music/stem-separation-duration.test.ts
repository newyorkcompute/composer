import { describe, expect, it } from "vitest";

import {
  computeRequiredStemCoverageBeats,
  validateStemSeparationDurations,
} from "./stem-separation-duration";

describe("validateStemSeparationDurations", () => {
  it("requires each stem to cover the visible source window", () => {
    const required = computeRequiredStemCoverageBeats({
      sourceOffsetBeats: 4,
      durationBeats: 16,
    });
    expect(required).toBe(20);

    expect(
      validateStemSeparationDurations({
        requiredCoverageBeats: required,
        stemDurationBeats: [20, 20.5],
      }),
    ).toEqual({ ok: true });

    expect(
      validateStemSeparationDurations({
        requiredCoverageBeats: required,
        stemDurationBeats: [19, 20],
      }).ok,
    ).toBe(false);
  });

  it("rejects stems whose durations disagree beyond MP3 padding tolerance", () => {
    expect(
      validateStemSeparationDurations({
        requiredCoverageBeats: 16,
        stemDurationBeats: [16, 18],
      }).ok,
    ).toBe(false);

    expect(
      validateStemSeparationDurations({
        requiredCoverageBeats: 16,
        stemDurationBeats: [16.2, 16.5],
      }),
    ).toEqual({ ok: true });
  });
});
