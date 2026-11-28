import { describe, expect, it } from "vitest";
import { createDefaultTrackInserts } from "@composer/desktop/shared/track-inserts";
import { createDefaultTrackAutomation } from "@composer/desktop/shared/track-automation";
import { buildClipEnvelopeAutomation } from "./clip-envelope";
import type { AudioClip, AudioTrack, Track } from "@/lib/project";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@/lib/project/types";
import {
  audioClipsForPlaybackSegment,
  audioLookaheadScheduleEvent,
  audioSourceOffsetBeats,
  midiLookaheadScheduleEvent,
  midiNotesForPlayback,
  midiPlaybackDurationSeconds,
  normalizeActiveCycleRange,
  playbackScheduleEvent,
  resolveActivePlaybackStartBeat,
} from "./playback-schedule";

const cycle = { startBeat: 16, endBeat: 32 };

describe("midiNotesForPlayback", () => {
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

  it("windowed midiNotesForPlayback only materializes onsets in the schedule range", () => {
    const clip = {
      id: "clip-long-loop",
      trackId: "trk",
      name: "Loop",
      startBeat: 8,
      durationBeats: 64,
      loopLengthBeats: 4,
      locked: false,
      notes: [
        { id: "n1", pitch: 60, startBeat: 8, durationBeats: 1, velocity: 90 },
        { id: "n2", pitch: 64, startBeat: 10, durationBeats: 0.5, velocity: 80 },
      ],
    };

    const windowed = midiNotesForPlayback(clip, 16, 24);
    const full = midiNotesForPlayback(clip);

    expect(windowed.map((note) => note.startBeat).sort((a, b) => a - b)).toEqual([
      16, 18, 20, 22,
    ]);
    expect(full.length).toBeGreaterThan(windowed.length);
    expect(full.length).toBe(32);
  });
});

describe("midiLookaheadScheduleEvent", () => {
  it("schedules a note inside the window with full duration past scheduleUntil", () => {
    const event = midiLookaheadScheduleEvent(
      4,
      6,
      0,
      0,
      8,
      64,
      false,
      null,
    );

    expect(event).toEqual({
      transportDelayBeats: 4,
      playDurationBeats: 6,
      timelineOffsetBeats: 0,
    });
  });

  it("returns null when the note onset is outside the window", () => {
    expect(
      midiLookaheadScheduleEvent(8, 2, 0, 0, 8, 64, false, null),
    ).toBeNull();
    expect(
      midiLookaheadScheduleEvent(2, 2, 0, 4, 8, 64, false, null),
    ).toBeNull();
  });

  it("caps duration at the content horizon and cycle end", () => {
    expect(
      midiLookaheadScheduleEvent(28, 8, 16, 16, 32, 64, true, cycle),
    ).toEqual({
      transportDelayBeats: 12,
      playDurationBeats: 4,
      timelineOffsetBeats: 0,
    });

    expect(
      midiLookaheadScheduleEvent(20, 12, 16, 16, 24, 30, false, null),
    ).toEqual({
      transportDelayBeats: 4,
      playDurationBeats: 10,
      timelineOffsetBeats: 0,
    });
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

describe("midiPlaybackDurationSeconds", () => {
  it("uses the exact capped duration without a playback floor", () => {
    expect(midiPlaybackDurationSeconds(4, 0.5)).toBe(2);
    expect(midiPlaybackDurationSeconds(0.02, 0.5)).toBe(0.01);
  });

  it("never extends a note past the cycle boundary via a minimum duration", () => {
    const secondsPerBeat = 60 / 120;
    const event = playbackScheduleEvent(31.98, 2, 16, 32, true, cycle);

    expect(event?.playDurationBeats).toBeCloseTo(0.02, 5);
    const durationSeconds = midiPlaybackDurationSeconds(event!.playDurationBeats, secondsPerBeat);
    expect(durationSeconds).toBeCloseTo(0.01, 5);
    expect(durationSeconds).toBeLessThan(0.05);
  });
});

describe("audioLookaheadScheduleEvent", () => {
  it("schedules full remaining duration when play onset is inside the window", () => {
    const event = audioLookaheadScheduleEvent(0, 32, 0, 0, 8, 64, false, null);

    expect(event).toEqual({
      transportDelayBeats: 0,
      playDurationBeats: 32,
      timelineOffsetBeats: 0,
    });
  });

  it("returns null when play onset is outside the lookahead window", () => {
    expect(audioLookaheadScheduleEvent(0, 32, 0, 8, 16, 64, false, null)).toBeNull();
    expect(audioLookaheadScheduleEvent(20, 4, 0, 0, 8, 64, false, null)).toBeNull();
  });

  it("schedules mid-clip seek onset once with remaining duration to content horizon", () => {
    const event = audioLookaheadScheduleEvent(12, 12, 16, 16, 24, 32, true, cycle);

    expect(event).toEqual({
      transportDelayBeats: 0,
      playDurationBeats: 8,
      timelineOffsetBeats: 4,
    });
  });
});

describe("audioClipsForPlaybackSegment", () => {
  const audioClip = (
    id: string,
    startBeat: number,
    durationBeats: number,
  ): AudioClip => ({
    id,
    trackId: "audio-track",
    name: id,
    startBeat,
    durationBeats,
    assetPath: `assets/${id}.wav`,
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
  });

  const audioTrack = (clips: AudioClip[]): AudioTrack => ({
    id: "audio-track",
    name: "Audio",
    kind: "audio",
    mute: false,
    solo: false,
    volume: 1,
    pan: 0,
    locked: false,
    inserts: createDefaultTrackInserts(),
    automation: createDefaultTrackAutomation(),
    takeFolders: [],
    clips,
  });

  it("collects audible clips whose play onset falls in the window", () => {
    const tracks: Track[] = [
      audioTrack([
        audioClip("clip-a", 20, 4),
        audioClip("clip-b", 40, 4),
      ]),
    ];

    expect(
      audioClipsForPlaybackSegment(tracks, 16, 16, 32, 32, true, cycle).map(
        (clip) => clip.id,
      ),
    ).toEqual(["clip-a"]);
  });

  it("deduplicates repeated clip references in the same segment", () => {
    const shared = audioClip("shared", 20, 4);
    const tracks: Track[] = [
      audioTrack([shared]),
      {
        ...audioTrack([shared]),
        id: "audio-track-2",
        clips: [{ ...shared, trackId: "audio-track-2" }],
      },
    ];

    expect(
      audioClipsForPlaybackSegment(tracks, 16, 16, 32, 32, true, cycle),
    ).toHaveLength(1);
  });

  it("skips muted tracks when no solo is active", () => {
    const tracks: Track[] = [
      { ...audioTrack([audioClip("muted", 20, 4)]), mute: true },
    ];

    expect(
      audioClipsForPlaybackSegment(tracks, 16, 16, 32, 32, true, cycle),
    ).toEqual([]);
  });

  it("omits inactive take-folder takes from the preload set", () => {
    const folder = {
      id: "tf-1",
      startBeat: 0,
      durationBeats: 16,
      takeClipIds: ["clip-a", "clip-b"],
      activeTakeClipId: "clip-a",
      expanded: false,
      compRegions: [],
    };
    const tracks: Track[] = [
      {
        ...audioTrack([
          audioClip("clip-a", 16, 8),
          audioClip("clip-b", 16, 8),
        ]),
        takeFolders: [folder],
      },
    ];

    expect(
      audioClipsForPlaybackSegment(tracks, 16, 16, 32, 32, true, cycle).map(
        (clip) => clip.id,
      ),
    ).toEqual(["clip-a"]);
  });

  it("includes comp-selected inactive takes for their audible window", () => {
    const tracks: Track[] = [
      {
        ...audioTrack([
          audioClip("clip-a", 16, 8),
          audioClip("clip-b", 16, 8),
        ]),
        takeFolders: [
          {
            id: "tf-comp",
            startBeat: 16,
            durationBeats: 8,
            takeClipIds: ["clip-a", "clip-b"],
            activeTakeClipId: "clip-a",
            expanded: false,
            compRegions: [
              {
                id: "cr-1",
                startBeat: 18,
                durationBeats: 2,
                takeClipId: "clip-b",
              },
            ],
          },
        ],
      },
    ];

    expect(
      audioClipsForPlaybackSegment(tracks, 16, 17, 24, 32, true, cycle).map(
        (clip) => clip.id,
      ),
    ).toEqual(expect.arrayContaining(["clip-a", "clip-b"]));
  });

  it("collects looped audio clips whose repeated iterations intersect the window", () => {
    const loopedClip: AudioClip = {
      ...audioClip("looped", 0, 24),
      loopLengthBeats: 4,
    };
    const tracks: Track[] = [audioTrack([loopedClip])];

    expect(
      audioClipsForPlaybackSegment(tracks, 16, 16, 32, 32, true, cycle).map(
        (clip) => clip.id,
      ),
    ).toEqual(["looped"]);
  });
});

describe("clip envelope with playbackScheduleEvent", () => {
  const secondsPerBeat = 0.5;

  it("builds mid-clip fade automation from schedule offsets", () => {
    const event = playbackScheduleEvent(12, 12, 16, 32, true, cycle);
    expect(event).toEqual({
      transportDelayBeats: 0,
      playDurationBeats: 8,
      timelineOffsetBeats: 4,
    });

    const envelope = buildClipEnvelopeAutomation(
      { durationBeats: 12, gain: 1, fadeInBeats: 2, fadeOutBeats: 2 },
      event!.timelineOffsetBeats,
      event!.playDurationBeats,
      secondsPerBeat,
    );

    expect(envelope.initialGain).toBe(1);
    expect(envelope.points).toEqual([
      { timeSeconds: 3, gain: 1 },
      { timeSeconds: 4, gain: 0 },
    ]);
  });
});
