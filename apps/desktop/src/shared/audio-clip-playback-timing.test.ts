import { describe, expect, it, vi } from "vitest";

import type { AudioClipAlignment } from "@composer/song/audio-clip-alignment";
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
      isReversed: false,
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
    const source = { context: { sampleRate: 48_000 }, buffer: { duration: 600 }, start: vi.fn(), fadeIn: 0, fadeOut: 0 };
    const timing = stretchTimingAtTempo(120, {
      sourceOffsetBeats: 14,
      playDurationBeats: 4,
    });

    startPlaybackSource(source, timing, 1.5);

    // Beat 14 of audio matched to 120 BPM is 7 seconds in.
    expect(source.start).toHaveBeenCalledWith(
      expect.closeTo(1.5 - CUT_FADE_SECONDS, 8),
      expect.closeTo(7 - CUT_FADE_SECONDS, 8),
      expect.closeTo(timing.outputDurationSeconds + CUT_FADE_SECONDS, 8),
    );
    expect(timing.outputDurationSeconds).toBeLessThan(timing.requestedOutputDurationSeconds);
  });
});

describe("cut fades", () => {
  const FILE_SECONDS = 4;
  const sampleRate = 48_000;
  const play = (
    time: number,
    sourceOffsetSeconds: number,
    outputDurationSeconds: number,
    isReversed = false,
  ) => {
    const source = {
      context: { sampleRate },
      buffer: { duration: FILE_SECONDS },
      start: vi.fn(),
      fadeIn: -1,
      fadeOut: -1,
    };
    const heardFrom = startPlaybackSource(
      source,
      { playbackRate: 1, sourceOffsetSeconds, outputDurationSeconds, isReversed },
      time,
    );
    const [start, offset, duration] = source.start.mock.calls[0]!;
    expect(start).toBe(heardFrom);
    return { start, offset, end: start + duration, fadeIn: source.fadeIn, fadeOut: source.fadeOut };
  };

  it("leaves a whole file alone, so loops of it stay seamless", () => {
    expect(play(1, 0, FILE_SECONDS)).toEqual({
      start: 1,
      offset: 0,
      end: 5,
      fadeIn: 0,
      fadeOut: 0,
    });
  });

  it("fades in before a cut, keeping the attack on it, and out at the end", () => {
    const { start, offset, end, fadeIn, fadeOut } = play(1, 0.5, 1);
    expect(start).toBeCloseTo(1 - CUT_FADE_SECONDS, 9);
    expect(offset).toBeCloseTo(0.5 - CUT_FADE_SECONDS, 9);
    expect(end).toBeCloseTo(2, 9);
    expect([fadeIn, fadeOut]).toEqual([CUT_FADE_SECONDS, CUT_FADE_SECONDS]);
  });

  it("fades after the cuts when reversed, since attacks then end on them", () => {
    const { start, offset, end, fadeIn, fadeOut } = play(1, 0.5, 1, true);
    expect([start, offset]).toEqual([1, 0.5]);
    expect(end).toBeCloseTo(2 + CUT_FADE_SECONDS, 9);
    expect([fadeIn, fadeOut]).toEqual([CUT_FADE_SECONDS, CUT_FADE_SECONDS]);
    expect(play(1, 0, FILE_SECONDS, true)).toMatchObject({ end: 5, fadeIn: 0, fadeOut: 0 });
  });

  it("does not start before an export does", () => {
    expect(play(0, 0.5, 1)).toMatchObject({ start: 0, offset: 0.5, fadeIn: CUT_FADE_SECONDS });
  });

  it("does not reach back past the start of the file", () => {
    expect(play(1, 0.001, 1)).toMatchObject({
      offset: expect.closeTo(0, 9),
      fadeIn: 0.001,
    });
  });

  it.each([false, true])("keeps slices that touch in step on whole samples", (isReversed) => {
    const cuts = [0, 0.123_456, 0.234_567, 0.5];
    const played = cuts
      .slice(0, -1)
      .map((cut, index) => play(1 + cut, cut, cuts[index + 1]! - cut, isReversed));
    for (const [index, { start, offset, end }] of played.entries()) {
      expect(offset * sampleRate).toBeCloseTo(Math.round(offset * sampleRate), 6);
      expect(start - offset).toBeCloseTo(1, 9);
      const next = played[index + 1];
      if (next) expect(end - next.start).toBeCloseTo(CUT_FADE_SECONDS, 9);
    }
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
