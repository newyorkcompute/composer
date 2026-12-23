import { describe, expect, it, vi } from "vitest";

import type { AudioClipAlignment } from "./audio-clip-alignment";
import {
  computeAudioClipPlaybackTiming,
  LIVE_BOUNCE_TIMING_PARITY_TOLERANCE_MS,
  mapClipBeatsToSourceSeconds,
  projectSecondsPerBeat,
  resolveAudioClipStretchRate,
  CUT_FADE_SECONDS,
  startPlaybackSource,
  timingParityDeltaMs,
  timingWithinLiveBounceParity,
} from "./audio-clip-playback-timing";

const stretchAlignment: AudioClipAlignment = {
  requestedDurationSeconds: 8,
  sourceDurationSeconds: 9,
  requestedDurationBeats: 16,
  driftMs: 1000,
  driftBeats: 1,
  tempoBpm: 120,
  mode: "stretch",
  sourceSecondsPerBeat: 9 / 16,
};

function stretchTimingAtTempo(
  tempoBpm: number,
  overrides: Partial<{
    sourceOffsetBeats: number;
    timelineOffsetBeats: number;
    playDurationBeats: number;
    alignment: AudioClipAlignment;
  }> = {},
) {
  return computeAudioClipPlaybackTiming({
    sourceOffsetBeats: overrides.sourceOffsetBeats ?? 0,
    timelineOffsetBeats: overrides.timelineOffsetBeats ?? 0,
    playDurationBeats: overrides.playDurationBeats ?? 16,
    projectTempoBpm: tempoBpm,
    alignment: overrides.alignment ?? stretchAlignment,
  });
}

describe("computeAudioClipPlaybackTiming", () => {
  it("preserves 1:1 player timing without alignment", () => {
    const timing = computeAudioClipPlaybackTiming({
      sourceOffsetBeats: 2,
      timelineOffsetBeats: 4,
      playDurationBeats: 8,
      projectTempoBpm: 120,
    });

    expect(timing).toEqual({
      sourceOffsetSeconds: 3,
      sourceDurationSeconds: 4,
      requestedOutputDurationSeconds: 4,
      outputDurationSeconds: 4,
      playbackRate: 1,
      playbackRateLimited: false,
    });
  });

  it("computes stretch mapping with playbackRate > 1 when source is longer per beat", () => {
    const timing = stretchTimingAtTempo(120);

    expect(timing.sourceOffsetSeconds).toBe(0);
    expect(timing.sourceDurationSeconds).toBeCloseTo(9, 5);
    expect(timing.requestedOutputDurationSeconds).toBe(8);
    expect(timing.outputDurationSeconds).toBe(8);
    expect(timing.playbackRate).toBeCloseTo((9 / 16) / 0.5, 5);
  });

  it("scales stretch offsets and durations at different tempos", () => {
    const at90 = stretchTimingAtTempo(90, {
      sourceOffsetBeats: 1,
      timelineOffsetBeats: 2,
      playDurationBeats: 32,
    });
    const at140 = stretchTimingAtTempo(140, {
      sourceOffsetBeats: 1,
      timelineOffsetBeats: 2,
      playDurationBeats: 32,
    });

    expect(at90.sourceOffsetSeconds).toBeCloseTo(3 * (9 / 16), 5);
    expect(at90.requestedOutputDurationSeconds).toBeCloseTo(32 * projectSecondsPerBeat(90), 5);
    expect(at140.playbackRate).toBeCloseTo((9 / 16) / projectSecondsPerBeat(140), 5);
  });

  it("caps output duration when stretch source tail is shorter than requested timeline", () => {
    const timing = computeAudioClipPlaybackTiming({
      sourceOffsetBeats: 14,
      timelineOffsetBeats: 0,
      playDurationBeats: 4,
      projectTempoBpm: 120,
      alignment: stretchAlignment,
    });

    const playbackRate = (9 / 16) / 0.5;
    const remainingSourceSeconds = 9 - 14 * (9 / 16);
    const maxAchievableOutput = remainingSourceSeconds / playbackRate;

    expect(timing.sourceDurationSeconds).toBeCloseTo(remainingSourceSeconds, 5);
    expect(timing.requestedOutputDurationSeconds).toBe(2);
    expect(timing.outputDurationSeconds).toBeCloseTo(maxAchievableOutput, 5);
    expect(timing.outputDurationSeconds).toBeLessThan(timing.requestedOutputDurationSeconds);
  });

  it("clamps invalid playback rates to a safe finite range", () => {
    const extreme = computeAudioClipPlaybackTiming({
      sourceOffsetBeats: 0,
      timelineOffsetBeats: 0,
      playDurationBeats: 4,
      projectTempoBpm: 300,
      alignment: {
        ...stretchAlignment,
        sourceSecondsPerBeat: 60,
      },
    });

    expect(extreme.playbackRate).toBe(16);
    expect(extreme.playbackRateLimited).toBe(true);
    expect(extreme.requestedOutputDurationSeconds).toBeCloseTo(4 * projectSecondsPerBeat(300), 5);
    expect(extreme.outputDurationSeconds).toBeCloseTo(9 / 16, 5);
    expect(extreme.outputDurationSeconds).toBeLessThan(extreme.requestedOutputDurationSeconds);
  });

  it("caps output duration when playback rate is limited below the ideal rate", () => {
    const timing = computeAudioClipPlaybackTiming({
      sourceOffsetBeats: 0,
      timelineOffsetBeats: 0,
      playDurationBeats: 4,
      projectTempoBpm: 20,
      alignment: {
        ...stretchAlignment,
        sourceSecondsPerBeat: 0.05,
      },
    });

    expect(timing.playbackRate).toBe(1 / 16);
    expect(timing.playbackRateLimited).toBe(true);
    expect(timing.sourceDurationSeconds).toBeCloseTo(0.2, 5);
    expect(timing.outputDurationSeconds).toBeCloseTo(0.2 / (1 / 16), 5);
    expect(timing.outputDurationSeconds).toBeLessThan(timing.requestedOutputDurationSeconds);
  });

  it("clamps stretch source windows to decoded source duration", () => {
    const timing = computeAudioClipPlaybackTiming({
      sourceOffsetBeats: 14,
      timelineOffsetBeats: 0,
      playDurationBeats: 4,
      projectTempoBpm: 120,
      alignment: stretchAlignment,
    });

    expect(timing.sourceOffsetSeconds).toBeCloseTo(14 * (9 / 16), 5);
    expect(timing.sourceDurationSeconds).toBeCloseTo(9 - 14 * (9 / 16), 5);
  });

  it("flags playbackRateLimited when tempo pushes stretch beyond bounds", () => {
    const timing = stretchTimingAtTempo(300, {
      playDurationBeats: 4,
      alignment: {
        ...stretchAlignment,
        sourceSecondsPerBeat: 60,
      },
    });
    expect(timing.playbackRateLimited).toBe(true);
  });
});

describe("resolveAudioClipStretchRate", () => {
  it("follows the tempo for stretched clips and leaves others alone", () => {
    expect(resolveAudioClipStretchRate(stretchAlignment, 120)).toBeCloseTo(1.125, 8);
    expect(resolveAudioClipStretchRate(stretchAlignment, 60)).toBeCloseTo(0.5625, 8);
    expect(resolveAudioClipStretchRate(undefined, 120)).toBe(1);
    expect(resolveAudioClipStretchRate({ ...stretchAlignment, mode: "keep" }, 120)).toBe(1);
  });

  it("is exactly 1 when the audio is already at the project tempo", () => {
    const alignment = { ...stretchAlignment, sourceSecondsPerBeat: 60 / 123 + 1e-10 };
    expect(resolveAudioClipStretchRate(alignment, 123)).toBe(1);
  });
});

describe("mapClipBeatsToSourceSeconds", () => {
  it("maps stretch clip beats via sourceSecondsPerBeat", () => {
    expect(mapClipBeatsToSourceSeconds(4, 120, stretchAlignment)).toBeCloseTo(
      4 * (9 / 16),
      5,
    );
  });

  it("maps non-stretch clip beats via project tempo", () => {
    expect(mapClipBeatsToSourceSeconds(4, 120)).toBe(2);
  });
});

describe("startPlaybackSource", () => {
  it("starts at the offset's place in the stretched audio, with capped duration", () => {
    const source = { start: vi.fn(), fadeIn: 0, fadeOut: 0 };
    const timing = stretchTimingAtTempo(120, {
      sourceOffsetBeats: 14,
      playDurationBeats: 4,
    });

    startPlaybackSource(source, timing, 1.5);

    // Beat 14 of audio matched to 120 BPM is 7 seconds in.
    expect(source.start).toHaveBeenCalledWith(
      1.5,
      expect.closeTo(7, 8),
      timing.outputDurationSeconds + CUT_FADE_SECONDS,
    );
    expect(timing.outputDurationSeconds).toBeLessThan(timing.requestedOutputDurationSeconds);
  });
});

describe("cut fades", () => {
  const start = (sourceOffsetSeconds: number) => {
    const source = { start: vi.fn(), fadeIn: 0, fadeOut: 0 };
    startPlaybackSource(
      source,
      { playbackRate: 1, sourceOffsetSeconds, outputDurationSeconds: 1 },
      0,
    );
    return source;
  };

  it("keeps the attack of a file that plays from its start", () => {
    expect(start(0)).toMatchObject({ fadeIn: 0, fadeOut: CUT_FADE_SECONDS });
  });

  it("fades in a clip cut from the middle of a file", () => {
    expect(start(0.5)).toMatchObject({
      fadeIn: CUT_FADE_SECONDS,
      fadeOut: CUT_FADE_SECONDS,
    });
  });
});

describe("timingWithinLiveBounceParity", () => {
  it("accepts identical stretch timing within tolerance", () => {
    const timing = stretchTimingAtTempo(120, {
      sourceOffsetBeats: 1.5,
      timelineOffsetBeats: 2,
      playDurationBeats: 64,
    });
    expect(timingWithinLiveBounceParity(timing, timing)).toBe(true);
    expect(timingParityDeltaMs(timing, timing)).toBe(0);
    expect(timingParityDeltaMs(timing, timing)).toBeLessThanOrEqual(
      LIVE_BOUNCE_TIMING_PARITY_TOLERANCE_MS,
    );
  });

  it("matches player timing exactly", () => {
    const timing = computeAudioClipPlaybackTiming({
      sourceOffsetBeats: 0.5,
      timelineOffsetBeats: 1,
      playDurationBeats: 12,
      projectTempoBpm: 128,
    });

    expect(timingWithinLiveBounceParity(timing, timing)).toBe(true);
    expect(timingParityDeltaMs(timing, timing)).toBe(0);
  });
});
