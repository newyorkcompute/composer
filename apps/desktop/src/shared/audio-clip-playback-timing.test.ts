import { describe, expect, it, vi } from "vitest";

import type { AudioClipAlignment } from "./audio-clip-alignment";
import {
  computeAudioClipPlaybackTiming,
  LIVE_BOUNCE_TIMING_PARITY_TOLERANCE_MS,
  mapClipBeatsToSourceSeconds,
  projectSecondsPerBeat,
  resolveAudioClipPlayerKind,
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
      playerKind: "player",
      sourceOffsetSeconds: 3,
      sourceDurationSeconds: 4,
      requestedOutputDurationSeconds: 4,
      outputDurationSeconds: 4,
      playbackRate: 1,
      pitchPreserving: false,
      playbackRateLimited: false,
    });
  });

  it("computes stretch mapping with playbackRate > 1 when source is longer per beat", () => {
    const timing = stretchTimingAtTempo(120);

    expect(timing.playerKind).toBe("grainPlayer");
    expect(timing.pitchPreserving).toBe(true);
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

describe("resolveAudioClipPlayerKind", () => {
  it("returns grainPlayer for stretch alignment and player otherwise", () => {
    expect(resolveAudioClipPlayerKind(stretchAlignment)).toBe("grainPlayer");
    expect(resolveAudioClipPlayerKind(undefined)).toBe("player");
    expect(resolveAudioClipPlayerKind({ ...stretchAlignment, mode: "keep" })).toBe("player");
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
  it("sets playbackRate before GrainPlayer start with capped output duration", () => {
    const source = {
      playbackRate: 1,
      start: vi.fn(),
    };
    const timing = stretchTimingAtTempo(120, {
      sourceOffsetBeats: 14,
      playDurationBeats: 4,
    });

    startPlaybackSource(source, timing, 1.5);

    expect(source.playbackRate).toBeCloseTo(timing.playbackRate, 5);
    expect(source.start).toHaveBeenCalledWith(
      1.5,
      timing.sourceOffsetSeconds,
      timing.outputDurationSeconds,
    );
    expect(timing.outputDurationSeconds).toBeLessThan(timing.requestedOutputDurationSeconds);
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

    expect(timing.playerKind).toBe("player");
    expect(timingWithinLiveBounceParity(timing, timing)).toBe(true);
    expect(timingParityDeltaMs(timing, timing)).toBe(0);
  });
});
