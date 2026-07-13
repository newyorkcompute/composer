import { describe, expect, it } from "vitest";
import { SegmentGenerationState } from "./playback-segment-state";

describe("SegmentGenerationState", () => {
  it("begins at zero and increments on each segment", () => {
    const segments = new SegmentGenerationState();

    expect(segments.current()).toBe(0);

    const first = segments.beginSegment();
    const second = segments.beginSegment();

    expect(first).toBe(1);
    expect(second).toBe(2);
    expect(segments.current()).toBe(2);
  });

  it("invalidates prior segment generations after restart", () => {
    const segments = new SegmentGenerationState();
    const first = segments.beginSegment();

    const invalidated = segments.invalidate();

    expect(segments.isCurrent(first)).toBe(false);
    expect(segments.isCurrent(invalidated)).toBe(true);
  });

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
