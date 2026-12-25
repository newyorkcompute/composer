import { describe, expect, it } from "vitest";
import { SegmentGenerationState } from "./playback-segment-state";

describe("SegmentGenerationState", () => {
  it("invalidates the active segment before the replacement begins", () => {
    const segments = new SegmentGenerationState();
    const activeSegment = segments.beginSegment();

    const preloadWindow = segments.invalidate();

    expect(segments.isCurrent(activeSegment)).toBe(false);
    expect(segments.isCurrent(preloadWindow)).toBe(true);

    const replacementSegment = segments.beginSegment();

    expect(segments.isCurrent(preloadWindow)).toBe(false);
    expect(segments.isCurrent(replacementSegment)).toBe(true);
  });
});
