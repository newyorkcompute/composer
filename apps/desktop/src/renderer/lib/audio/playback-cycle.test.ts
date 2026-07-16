import { describe, expect, it } from "vitest";
import {
  activeCycleBoundary,
  clipOverlapsCycleBoundary,
  clipScheduleWindowsForPlayback,
  isBeatInsideCycle,
  normalizeBeatToCycle,
  PLAYBACK_LOOKAHEAD_BEATS,
  PLAYBACK_REFILL_LEAD_BEATS,
  playbackLookaheadWindowEnd,
  playbackScheduleHorizonBeat,
  remainingDurationBeforeCycleEnd,
  resolvePlaybackStartBeat,
  resolveTransportPlayStartBeat,
  wrapBeatAtCycleEnd,
} from "./playback-cycle";

const cycle = { startBeat: 16, endBeat: 32 };

describe("playback-cycle", () => {
  describe("resolveTransportPlayStartBeat", () => {
    it("starts at the cycle start when cycle is enabled", () => {
      expect(resolveTransportPlayStartBeat(20, true, cycle)).toBe(16);
      expect(resolveTransportPlayStartBeat(0, true, cycle)).toBe(16);
      expect(resolveTransportPlayStartBeat(32, true, cycle)).toBe(16);
    });

    it("keeps the playhead when cycle is disabled", () => {
      expect(resolveTransportPlayStartBeat(20, false, cycle)).toBe(20);
      expect(resolveTransportPlayStartBeat(40, false, null)).toBe(40);
    });
  });

  describe("resolvePlaybackStartBeat", () => {
    it("keeps the requested beat when cycle is disabled", () => {
      expect(resolvePlaybackStartBeat(10, false, cycle)).toBe(10);
      expect(resolvePlaybackStartBeat(40, false, null)).toBe(40);
    });

    it("keeps the playhead when it is inside the enabled range", () => {
      expect(resolvePlaybackStartBeat(16, true, cycle)).toBe(16);
      expect(resolvePlaybackStartBeat(20, true, cycle)).toBe(20);
      expect(resolvePlaybackStartBeat(31.99, true, cycle)).toBe(31.99);
    });

    it("starts at the cycle start when the playhead is outside the range", () => {
      expect(resolvePlaybackStartBeat(0, true, cycle)).toBe(16);
      expect(resolvePlaybackStartBeat(32, true, cycle)).toBe(16);
      expect(resolvePlaybackStartBeat(64, true, cycle)).toBe(16);
    });
  });

  describe("cycle boundary detection", () => {
    it("detects whether a beat is inside the half-open cycle range", () => {
      expect(isBeatInsideCycle(16, cycle)).toBe(true);
      expect(isBeatInsideCycle(31.5, cycle)).toBe(true);
      expect(isBeatInsideCycle(32, cycle)).toBe(false);
      expect(isBeatInsideCycle(15.99, cycle)).toBe(false);
    });

    it("reports the active boundary at the cycle edges", () => {
      expect(activeCycleBoundary(16, cycle)).toBe("start");
      expect(activeCycleBoundary(20, cycle)).toBe(null);
      expect(activeCycleBoundary(32, cycle)).toBe("end");
    });
  });

  describe("wrap and normalize", () => {
    it("wraps linear transport beats at the cycle end", () => {
      expect(wrapBeatAtCycleEnd(31, cycle)).toBe(31);
      expect(wrapBeatAtCycleEnd(32, cycle)).toBe(16);
      expect(wrapBeatAtCycleEnd(40, cycle)).toBe(24);
      expect(wrapBeatAtCycleEnd(48, cycle)).toBe(16);
    });

    it("normalizes any beat into the cycle range", () => {
      expect(normalizeBeatToCycle(20, cycle)).toBe(20);
      expect(normalizeBeatToCycle(36, cycle)).toBe(20);
      expect(normalizeBeatToCycle(8, cycle)).toBe(24);
    });

    it("reports remaining duration before the cycle end", () => {
      expect(remainingDurationBeforeCycleEnd(20, cycle)).toBe(12);
      expect(remainingDurationBeforeCycleEnd(32, cycle)).toBe(0);
      expect(remainingDurationBeforeCycleEnd(40, cycle)).toBe(0);
    });
  });

  describe("schedule horizon", () => {
    it("limits scheduling to the cycle end when cycle playback is enabled", () => {
      expect(playbackScheduleHorizonBeat(20, true, cycle, 64)).toBe(32);
      expect(playbackScheduleHorizonBeat(20, false, cycle, 64)).toBe(64);
      expect(playbackScheduleHorizonBeat(20, true, null, 64)).toBe(64);
    });
  });

  describe("lookahead window", () => {
    it("exports lookahead constants", () => {
      expect(PLAYBACK_LOOKAHEAD_BEATS).toBe(8);
      expect(PLAYBACK_REFILL_LEAD_BEATS).toBe(2);
    });

    it("caps the window at content horizon", () => {
      expect(playbackLookaheadWindowEnd(0, 64)).toBe(8);
      expect(playbackLookaheadWindowEnd(20, 32)).toBe(28);
      expect(playbackLookaheadWindowEnd(28, 32)).toBe(32);
    });

    it("handles inverted or zero-length ranges safely", () => {
      expect(playbackLookaheadWindowEnd(32, 32)).toBe(32);
      expect(playbackLookaheadWindowEnd(40, 32)).toBe(40);
      expect(playbackLookaheadWindowEnd(0, 64, 0)).toBe(0);
    });
  });

  describe("clipScheduleWindowsForPlayback", () => {
    it("returns no windows when the clip is entirely before playback", () => {
      expect(
        clipScheduleWindowsForPlayback(0, 8, 16, 32, true, cycle),
      ).toEqual([]);
    });

    it("schedules a clip fully inside the playback window", () => {
      expect(
        clipScheduleWindowsForPlayback(20, 4, 16, 32, true, cycle),
      ).toEqual([
        {
          timelineStartBeat: 20,
          durationBeats: 4,
          clipOffsetBeats: 0,
        },
      ]);
    });

    it("starts mid-clip when playback begins after the clip start", () => {
      expect(
        clipScheduleWindowsForPlayback(12, 12, 16, 32, true, cycle),
      ).toEqual([
        {
          timelineStartBeat: 16,
          durationBeats: 8,
          clipOffsetBeats: 4,
        },
      ]);
    });

    it("truncates at the cycle end when a clip crosses the boundary", () => {
      expect(
        clipScheduleWindowsForPlayback(28, 8, 16, 64, true, cycle),
      ).toEqual([
        {
          timelineStartBeat: 28,
          durationBeats: 4,
          clipOffsetBeats: 0,
        },
      ]);
    });

    it("truncates at the schedule horizon when cycle is disabled", () => {
      expect(
        clipScheduleWindowsForPlayback(28, 8, 16, 30, false, null),
      ).toEqual([
        {
          timelineStartBeat: 28,
          durationBeats: 2,
          clipOffsetBeats: 0,
        },
      ]);
    });

    it("returns no windows when the clip ends before playback starts", () => {
      expect(
        clipScheduleWindowsForPlayback(8, 4, 16, 32, true, cycle),
      ).toEqual([]);
    });

    it("returns no windows when the clip starts at or after the horizon", () => {
      expect(
        clipScheduleWindowsForPlayback(32, 4, 16, 32, true, cycle),
      ).toEqual([]);
    });
  });

  describe("clipOverlapsCycleBoundary", () => {
    it("detects clips that cross the cycle end", () => {
      expect(clipOverlapsCycleBoundary(28, 8, cycle)).toBe(true);
      expect(clipOverlapsCycleBoundary(20, 8, cycle)).toBe(false);
    });

    it("detects clips that cross the cycle start", () => {
      expect(clipOverlapsCycleBoundary(12, 8, cycle)).toBe(true);
      expect(clipOverlapsCycleBoundary(16, 8, cycle)).toBe(false);
    });

    it("does not flag clips fully outside the cycle", () => {
      expect(clipOverlapsCycleBoundary(0, 8, cycle)).toBe(false);
      expect(clipOverlapsCycleBoundary(40, 8, cycle)).toBe(false);
    });
  });
});
