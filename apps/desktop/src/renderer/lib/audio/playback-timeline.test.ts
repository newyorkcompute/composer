import { describe, expect, it } from "vitest";
import {
  timelineBeatAt,
  timelineEndSeconds,
  timelineWindows,
  type PlaybackTimeline,
} from "./playback-timeline";

const linear: PlaybackTimeline = {
  startBeat: 4,
  startSeconds: 0,
  secondsPerBeat: 0.5,
  projectEndBeat: 16,
  cycleRange: null,
};
const cycled: PlaybackTimeline = {
  ...linear,
  startBeat: 6,
  startSeconds: 1,
  cycleRange: { startBeat: 4, endBeat: 8 },
};

describe("playback timeline", () => {
  it("runs once to the project end without a cycle", () => {
    expect(timelineEndSeconds(linear)).toBe(6);
    expect(timelineBeatAt(linear, 2)).toBe(8);
    expect(timelineWindows(linear, 4, 8)).toEqual([
      { originBeat: 4, originSeconds: 0, fromBeat: 12, untilBeat: 16, endBeat: 16 },
    ]);
  });

  it("wraps beats at the cycle end", () => {
    expect(timelineEndSeconds(cycled)).toBe(Infinity);
    expect([1, 1.5, 2, 3.5, 4, 40].map((s) => timelineBeatAt(cycled, s))).toEqual([
      6, 7, 4, 7, 4, 4,
    ]);
  });

  it("splits a span into a part pass, whole passes and a remainder", () => {
    expect(
      timelineWindows(cycled, 1.5, 4.5).map((w) => [w.originSeconds, w.fromBeat, w.untilBeat]),
    ).toEqual([
      [1, 7, 8],
      [2, 4, 8],
      [4, 4, 5],
    ]);
  });

  it("places late passes without accumulated rounding", () => {
    const thirds = { ...cycled, startBeat: 4, startSeconds: 0, secondsPerBeat: 60 / 123 };
    const passSeconds = 4 * thirds.secondsPerBeat;
    const [window] = timelineWindows(thirds, 9999 * passSeconds, 10000 * passSeconds);
    expect(window!.originSeconds).toBeCloseTo(9999 * passSeconds, 9);
    expect(window!.fromBeat).toBeCloseTo(4, 6);
  });
});
