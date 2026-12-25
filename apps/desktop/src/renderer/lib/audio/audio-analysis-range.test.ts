import { describe, expect, it } from "vitest";
import {
  computeClipSourceWindowSeconds,
  mapAudioAnalysisSourceRange,
  secondsToSampleRange,
  sliceChannelDataForRange,
} from "./audio-analysis-range";

describe("mapAudioAnalysisSourceRange", () => {
  const clip = {
    clipId: "clip-1",
    startBeat: 0,
    durationBeats: 16,
    sourceOffsetBeats: 0,
  };

  it("maps full clip when no bar range is provided", () => {
    const result = mapAudioAnalysisSourceRange(clip, {
      tempoBpm: 120,
      beatsPerBar: 4,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.range.durationSeconds).toBe(8);
    expect(result.usedBarRange).toBeNull();
  });

  it("accepts the last bar of a clip that starts off the grid", () => {
    const result = mapAudioAnalysisSourceRange(
      { ...clip, startBeat: 1 / 3, durationBeats: 11 + 2 / 3 },
      { tempoBpm: 90, beatsPerBar: 4, barRange: { startBar: 2, endBar: 3 } },
    );
    expect(result.ok).toBe(true);
  });

  it("maps selected bar range fully inside clip", () => {
    const result = mapAudioAnalysisSourceRange(clip, {
      tempoBpm: 120,
      beatsPerBar: 4,
      barRange: { startBar: 1, endBar: 2 },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.range.durationSeconds).toBe(2);
    expect(result.usedBarRange).toEqual({ startBar: 1, endBar: 2 });
  });

  it("maps the bars of a reversed clip from right to left", () => {
    const result = mapAudioAnalysisSourceRange(
      { ...clip, isReversed: true },
      { tempoBpm: 120, beatsPerBar: 4, barRange: { startBar: 0, endBar: 1 } },
    );
    expect(result).toMatchObject({ range: { startSeconds: 6, endSeconds: 8 } });
  });

  it("follows the file's own tempo for a tempo-matched clip", () => {
    // 16 beats recorded at 90 BPM last 10.67 seconds, whatever the project tempo.
    const matched = { ...clip, sourceSecondsPerBeat: 60 / 90 };
    const timeline = { tempoBpm: 120, beatsPerBar: 4 };
    const whole = mapAudioAnalysisSourceRange(matched, timeline);
    const secondBar = mapAudioAnalysisSourceRange(matched, {
      ...timeline,
      barRange: { startBar: 1, endBar: 2 },
    });
    expect(whole.ok && whole.range.durationSeconds).toBeCloseTo(10.667, 3);
    expect(secondBar.ok && secondBar.range.startSeconds).toBeCloseTo(2.667, 3);
  });

  it("rejects partial overlap", () => {
    const result = mapAudioAnalysisSourceRange(clip, {
      tempoBpm: 120,
      beatsPerBar: 4,
      barRange: { startBar: 3, endBar: 6 },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("partial-overlap");
  });

  it("accounts for sourceOffsetBeats", () => {
    const result = mapAudioAnalysisSourceRange(
      { ...clip, sourceOffsetBeats: 4 },
      { tempoBpm: 120, beatsPerBar: 4 },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.range.startSeconds).toBe(2);
  });

  it("rejects invalid tempo", () => {
    const result = mapAudioAnalysisSourceRange(clip, {
      tempoBpm: 0,
      beatsPerBar: 4,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("invalid-tempo");
  });
});

describe("secondsToSampleRange", () => {
  it("converts seconds to inclusive sample indices", () => {
    const range = secondsToSampleRange(1, 2, 48_000);
    expect(range.startSample).toBe(48_000);
    expect(range.endSample).toBe(96_000);
    expect(range.sampleCount).toBe(48_000);
  });
});

describe("sliceChannelDataForRange", () => {
  it("slices channel data for mapped range", () => {
    const channel = new Float32Array([0, 0.25, 0.5, 0.75, 1]);
    const sliced = sliceChannelDataForRange([channel], 1, {
      startSeconds: 1,
      endSeconds: 3,
      durationSeconds: 2,
    });
    expect(Array.from(sliced[0]!)).toEqual([0.25, 0.5]);
  });
});

describe("computeClipSourceWindowSeconds", () => {
  it("computes source window from beats", () => {
    const window = computeClipSourceWindowSeconds(
      { sourceOffsetBeats: 2, durationBeats: 4 },
      120,
    );
    expect(window.startSeconds).toBe(1);
    expect(window.endSeconds).toBe(3);
    expect(window.durationSeconds).toBe(2);
  });
});
