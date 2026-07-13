import { describe, expect, it } from "vitest";
import { PlaybackRequestState } from "./playback-request-state";
import {
  audioSourceOffsetBeats,
  midiNotesForPlayback,
  normalizeActiveCycleRange,
  playbackEngine,
  playbackScheduleEvent,
  resolveActivePlaybackStartBeat,
} from "./playback-engine";

const cycle = { startBeat: 16, endBeat: 32 };

describe("playbackEngine queries", () => {
  it("exposes playing state and current beat without subscribing", () => {
    expect(typeof playbackEngine.isPlaying()).toBe("boolean");
    expect(typeof playbackEngine.getCurrentBeat()).toBe("number");
    expect(Number.isFinite(playbackEngine.getCurrentBeat())).toBe(true);
  });

  it("returns null meter reads for unknown tracks", () => {
    expect(playbackEngine.readTrackWaveform("missing-track")).toBeNull();
    expect(playbackEngine.getTrackMeterLevels("missing-track")).toBeNull();
    expect(playbackEngine.advanceTrackMeter("missing-track", 16)).toBe(false);
    expect(playbackEngine.isTrackAudibleById("missing-track")).toBe(false);
  });

  it("expands looped MIDI clips before playback scheduling", () => {
    const notes = midiNotesForPlayback({
      id: "clip-loop-playback",
      trackId: "trk",
      name: "Loop",
      startBeat: 0,
      durationBeats: 8,
      loopLengthBeats: 4,
      locked: false,
      notes: [{ id: "n1", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 100 }],
    });

    expect(notes.map((note) => note.startBeat)).toEqual([0, 4]);
  });
});

describe("playbackScheduleEvent", () => {
  it("schedules overlapping audio from seek start with source offset", () => {
    const event = playbackScheduleEvent(12, 12, 16, 32, true, cycle);

    expect(event).toEqual({
      transportDelayBeats: 0,
      playDurationBeats: 8,
      timelineOffsetBeats: 4,
    });
    expect(audioSourceOffsetBeats(2, event!.timelineOffsetBeats)).toBe(6);
  });

  it("schedules future audio with zero timeline offset", () => {
    const event = playbackScheduleEvent(20, 4, 16, 32, true, cycle);

    expect(event).toEqual({
      transportDelayBeats: 4,
      playDurationBeats: 4,
      timelineOffsetBeats: 0,
    });
    expect(audioSourceOffsetBeats(3, event!.timelineOffsetBeats)).toBe(3);
  });

  it("caps audio duration at the playback horizon", () => {
    const event = playbackScheduleEvent(28, 8, 16, 30, false, null);

    expect(event).toEqual({
      transportDelayBeats: 12,
      playDurationBeats: 2,
      timelineOffsetBeats: 0,
    });
  });

  it("schedules overlapping MIDI immediately with capped duration", () => {
    const event = playbackScheduleEvent(14, 6, 16, 32, true, cycle);

    expect(event).toEqual({
      transportDelayBeats: 0,
      playDurationBeats: 4,
      timelineOffsetBeats: 2,
    });
  });

  it("returns null when the event ends before playback starts", () => {
    expect(playbackScheduleEvent(8, 4, 16, 32, true, cycle)).toBeNull();
  });
});

describe("PlaybackRequestState cancellation", () => {
  it("invalidates async play continuations after stop", () => {
    const requests = new PlaybackRequestState();
    const generation = requests.requestPlay();

    expect(requests.isCurrent(generation)).toBe(true);

    requests.cancel();

    expect(requests.isCurrent(generation)).toBe(false);
  });

  it("preserves playback intent across supersede for seek resume", () => {
    const requests = new PlaybackRequestState();
    const initial = requests.requestPlay();

    const shouldResume = requests.supersede();
    const next = requests.requestPlay();

    expect(shouldResume).toBe(true);
    expect(requests.isCurrent(initial)).toBe(false);
    expect(requests.isCurrent(next)).toBe(true);
  });

  it("invalidates pending wrap callbacks after stop", () => {
    const requests = new PlaybackRequestState();
    const wrapGeneration = requests.requestPlay();

    requests.cancel();

    expect(requests.isCurrent(wrapGeneration)).toBe(false);
  });
});

describe("normalizeActiveCycleRange", () => {
  const cycle = { startBeat: 16, endBeat: 32 };

  it("passes through a valid in-bounds range", () => {
    expect(normalizeActiveCycleRange(true, cycle, 64)).toEqual({
      cycleEnabled: true,
      cycleRange: cycle,
    });
  });

  it("clamps range endpoints to the project end", () => {
    expect(normalizeActiveCycleRange(true, { startBeat: 8, endBeat: 48 }, 40)).toEqual({
      cycleEnabled: true,
      cycleRange: { startBeat: 8, endBeat: 40 },
    });
  });

  it("clamps negative beats to zero", () => {
    expect(normalizeActiveCycleRange(true, { startBeat: -4, endBeat: 16 }, 64)).toEqual({
      cycleEnabled: true,
      cycleRange: { startBeat: 0, endBeat: 16 },
    });
  });

  it("falls back to linear playback for zero-length ranges", () => {
    expect(normalizeActiveCycleRange(true, { startBeat: 16, endBeat: 16 }, 64)).toEqual({
      cycleEnabled: false,
      cycleRange: null,
    });
    expect(normalizeActiveCycleRange(true, { startBeat: 24, endBeat: 16 }, 64)).toEqual({
      cycleEnabled: false,
      cycleRange: null,
    });
  });

  it("falls back to linear playback when a stale range lies entirely past the project", () => {
    expect(normalizeActiveCycleRange(true, { startBeat: 48, endBeat: 64 }, 32)).toEqual({
      cycleEnabled: false,
      cycleRange: null,
    });
  });

  it("disables cycle when cycle is off or range is missing", () => {
    expect(normalizeActiveCycleRange(false, cycle, 64)).toEqual({
      cycleEnabled: false,
      cycleRange: null,
    });
    expect(normalizeActiveCycleRange(true, null, 64)).toEqual({
      cycleEnabled: false,
      cycleRange: null,
    });
  });
});

describe("resolveActivePlaybackStartBeat", () => {
  const cycle = { startBeat: 16, endBeat: 32 };

  it("keeps the playhead when it is inside a clamped range", () => {
    expect(resolveActivePlaybackStartBeat(20, true, cycle, 64)).toBe(20);
  });

  it("starts at the cycle start when the playhead is outside the range", () => {
    expect(resolveActivePlaybackStartBeat(0, true, cycle, 64)).toBe(16);
    expect(resolveActivePlaybackStartBeat(40, true, cycle, 64)).toBe(16);
  });

  it("resolves against a clamped stale range instead of scheduling past the project", () => {
    const staleRange = { startBeat: 16, endBeat: 64 };
    expect(resolveActivePlaybackStartBeat(20, true, staleRange, 32)).toBe(20);
    expect(resolveActivePlaybackStartBeat(40, true, staleRange, 32)).toBe(16);
  });

  it("uses linear playback when normalization disables an invalid range", () => {
    expect(resolveActivePlaybackStartBeat(40, true, { startBeat: 48, endBeat: 64 }, 32)).toBe(40);
  });
});
