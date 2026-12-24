import { barBeats } from "@composer/desktop/shared/time-signature";
import { describe, expect, it } from "vitest";
import { createDefaultTrackInserts, createTrackInsert } from "@composer/desktop/shared/track-inserts";
import { createDefaultTrackAutomation } from "@composer/desktop/shared/track-automation";
import { createInitialStore, createSharedEffect, DEMO_PROJECT, projectReducer } from "@/lib/project";
import type { AudioClip, Project } from "@/lib/project";
import {
  computeAudioClipPlaybackTiming,
  timingWithinLiveBounceParity,
} from "@composer/desktop/shared/audio-clip-playback-timing";
import { buildBounceSchedule } from "./bounce-schedule";
import { audioLookaheadScheduleEvent } from "./playback-schedule";

const silentAudioClip = (overrides: Partial<AudioClip> = {}): AudioClip => ({
  id: "clip-audio",
  trackId: "trk-audio",
  name: "Take",
  startBeat: 0,
  durationBeats: 4,
  assetPath: "assets/take.wav",
  sourceOffsetBeats: 0,
  gain: 1,
  fadeInBeats: 0,
  fadeOutBeats: 0,
  fadeInOffsetBeats: 0,
  fadeOutOffsetBeats: 0,
  fadeOutAnchorBeats: 0,
  locked: false,
  ...overrides,
});

const stretchAlignment = {
  requestedDurationSeconds: 4,
  sourceDurationSeconds: 4.5,
  requestedDurationBeats: 8,
  driftMs: 500,
  driftBeats: 0.5,
  tempoBpm: 128,
  mode: "stretch" as const,
  sourceSecondsPerBeat: 4.5 / 8,
};

function stretchAudioClip(overrides: Partial<AudioClip> = {}): AudioClip {
  return silentAudioClip({
    durationBeats: 8,
    sourceOffsetBeats: 2,
    alignment: stretchAlignment,
    ...overrides,
  });
}

function projectWithStretchAudio(overrides?: Partial<Project>): Project {
  return projectWithAudio({
    tempo: 128,
    lengthBars: 4,
    tracks: [
      {
        id: "trk-audio",
        name: "Vocals",
        kind: "audio",
        mute: false,
        solo: false,
        volume: 1,
        pan: 0,
        locked: false,
        inserts: createDefaultTrackInserts(),
        automation: createDefaultTrackAutomation(),
        clips: [stretchAudioClip({ startBeat: 4, durationBeats: 16 })],
      },
    ],
    ...overrides,
  });
}

function projectWithAudio(overrides?: Partial<Project>): Project {
  return {
    ...DEMO_PROJECT,
    lengthBars: 2,
    tracks: [
      {
        id: "trk-audio",
        name: "Vocals",
        kind: "audio",
        mute: false,
        solo: false,
        volume: 0.8,
        pan: -0.25,
        locked: false,
        inserts: createDefaultTrackInserts(),
        automation: createDefaultTrackAutomation(),
        clips: [silentAudioClip()],
      },
      {
        id: "trk-midi",
        name: "Bass",
        kind: "midi",
        instrumentId: "sub-bass",
        mute: false,
        solo: false,
        volume: 1,
        pan: 0.25,
        locked: false,
        inserts: createDefaultTrackInserts(),
        automation: createDefaultTrackAutomation(),
        clips: [
          {
            id: "clip-bass",
            trackId: "trk-midi",
            name: "Bass",
            startBeat: 0,
            durationBeats: 4,
            locked: false,
            notes: [
              {
                id: "n1",
                pitch: 36,
                startBeat: 0,
                durationBeats: 1,
                velocity: 100,
              },
            ],
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe("buildBounceSchedule instrumentId", () => {
  it("stamps instrumentId from the track", () => {
    const schedule = buildBounceSchedule(projectWithAudio());
    expect(schedule.midiEvents[0]?.instrumentId).toBe("sub-bass");
  });

  it("uses explicit instrumentId instead of name heuristics", () => {
    const schedule = buildBounceSchedule(
      projectWithAudio({
        tracks: [
          {
            id: "trk-audio",
            name: "Vocals",
            kind: "audio",
            mute: false,
            solo: false,
            volume: 0.8,
            pan: -0.25,
            locked: false,
            inserts: createDefaultTrackInserts(),
            automation: createDefaultTrackAutomation(),
            clips: [silentAudioClip()],
          },
          {
            id: "trk-midi",
            name: "Bass",
            kind: "midi",
            instrumentId: "piano",
            mute: false,
            solo: false,
            volume: 1,
            pan: 0.25,
            locked: false,
            inserts: createDefaultTrackInserts(),
            automation: createDefaultTrackAutomation(),
            clips: [
              {
                id: "clip-bass",
                trackId: "trk-midi",
                name: "Bass",
                startBeat: 0,
                durationBeats: 4,
                locked: false,
                notes: [
                  {
                    id: "n1",
                    pitch: 36,
                    startBeat: 0,
                    durationBeats: 1,
                    velocity: 100,
                  },
                ],
              },
            ],
          },
        ],
      }),
    );
    expect(schedule.midiEvents[0]?.instrumentId).toBe("piano");
  });
});

describe("buildBounceSchedule", () => {
  it("includes audible midi and audio events with project duration", () => {
    const schedule = buildBounceSchedule(projectWithAudio({ masterVolume: 0.6 }));
    expect(schedule.durationSeconds).toBeCloseTo((8 / 128) * 60, 5);
    expect(schedule.masterVolume).toBe(0.6);
    expect(schedule.channels).toHaveLength(2);
    expect(schedule.channels.map(({ trackId, volume, pan }) => ({ trackId, volume, pan }))).toEqual([
      { trackId: "trk-audio", volume: 0.8, pan: -0.25 },
      { trackId: "trk-midi", volume: 1, pan: 0.25 },
    ]);
    for (const channel of schedule.channels) {
      expect(channel.inserts).toEqual(createDefaultTrackInserts());
      expect(channel.inserts).not.toBe(
        projectWithAudio({ masterVolume: 0.6 }).tracks.find((track) => track.id === channel.trackId)
          ?.inserts,
      );
    }
    expect(schedule.midiEvents).toHaveLength(1);
    expect(schedule.audioEvents).toHaveLength(1);
    expect(schedule.requiredAssetPaths).toEqual(["assets/take.wav"]);
    expect(schedule.midiEvents[0]?.instrumentId).toBe("sub-bass");
  });

  it("respects mute", () => {
    const schedule = buildBounceSchedule(
      projectWithAudio({
        tracks: [
          {
            id: "trk-audio",
            name: "Vocals",
            kind: "audio",
            mute: true,
            solo: false,
            volume: 0.8,
            pan: -0.25,
            locked: false,
            inserts: createDefaultTrackInserts(),
            automation: createDefaultTrackAutomation(),
            clips: [silentAudioClip()],
          },
          {
            id: "trk-midi",
            name: "Bass",
            kind: "midi",
            instrumentId: "sub-bass",
            mute: false,
            solo: false,
            volume: 1,
            pan: 0.25,
            locked: false,
            inserts: createDefaultTrackInserts(),
            automation: createDefaultTrackAutomation(),
            clips: [
              {
                id: "clip-bass",
                trackId: "trk-midi",
                name: "Bass",
                startBeat: 0,
                durationBeats: 4,
                locked: false,
                notes: [
                  {
                    id: "n1",
                    pitch: 36,
                    startBeat: 0,
                    durationBeats: 1,
                    velocity: 100,
                  },
                ],
              },
            ],
          },
        ],
      }),
    );
    expect(schedule.channels.map((c) => c.trackId)).toEqual(["trk-midi"]);
    expect(schedule.audioEvents).toHaveLength(0);
    expect(schedule.midiEvents).toHaveLength(1);
  });

  it("respects solo", () => {
    const schedule = buildBounceSchedule(
      projectWithAudio({
        tracks: [
          {
            id: "trk-audio",
            name: "Vocals",
            kind: "audio",
            mute: false,
            solo: true,
            volume: 0.8,
            pan: -0.25,
            locked: false,
            inserts: createDefaultTrackInserts(),
            automation: createDefaultTrackAutomation(),
            clips: [silentAudioClip()],
          },
          {
            id: "trk-midi",
            name: "Bass",
            kind: "midi",
            instrumentId: "sub-bass",
            mute: false,
            solo: false,
            volume: 1,
            pan: 0.25,
            locked: false,
            inserts: createDefaultTrackInserts(),
            automation: createDefaultTrackAutomation(),
            clips: [
              {
                id: "clip-bass",
                trackId: "trk-midi",
                name: "Bass",
                startBeat: 0,
                durationBeats: 4,
                locked: false,
                notes: [
                  {
                    id: "n1",
                    pitch: 36,
                    startBeat: 0,
                    durationBeats: 1,
                    velocity: 100,
                  },
                ],
              },
            ],
          },
        ],
      }),
    );
    expect(schedule.channels.map((c) => c.trackId)).toEqual(["trk-audio"]);
    expect(schedule.midiEvents).toHaveLength(0);
    expect(schedule.audioEvents).toHaveLength(1);
  });

  it("applies clip envelopes and source offsets on audio events", () => {
    const schedule = buildBounceSchedule(
      projectWithAudio({
        tracks: [
          {
            id: "trk-audio",
            name: "Vocals",
            kind: "audio",
            mute: false,
            solo: false,
            volume: 1,
            pan: -0.25,
            locked: false,
            inserts: createDefaultTrackInserts(),
            automation: createDefaultTrackAutomation(),
            clips: [
              silentAudioClip({
                gain: 0.5,
                fadeInBeats: 1,
                sourceOffsetBeats: 2,
                durationBeats: 4,
              }),
            ],
          },
        ],
      }),
    );
    const event = schedule.audioEvents[0]!;
    expect(event.initialGain).toBe(0);
    expect(event.sourceOffsetSeconds).toBeCloseTo((2 / 128) * 60, 5);
    expect(event.points.some((point) => point.gain === 0.5)).toBe(true);
  });

  it("skips empty projects with zero duration", () => {
    const schedule = buildBounceSchedule({
      ...DEMO_PROJECT,
      lengthBars: 0,
      tracks: [],
    });
    expect(schedule.durationSeconds).toBe(0);
    expect(schedule.midiEvents).toHaveLength(0);
    expect(schedule.audioEvents).toHaveLength(0);
  });

  it("isolates a single track when includeTrackIds is set", () => {
    const schedule = buildBounceSchedule(projectWithAudio(), {
      includeTrackIds: ["trk-midi"],
      ignoreMixAudibility: true,
    });
    expect(schedule.channels.map((channel) => channel.trackId)).toEqual(["trk-midi"]);
    expect(schedule.midiEvents).toHaveLength(1);
    expect(schedule.audioEvents).toHaveLength(0);
  });

  it("runs the whole mix through its devices and leaves room for their tail", () => {
    const delay = createTrackInsert("delay");
    const plain = buildBounceSchedule(projectWithAudio());
    const schedule = buildBounceSchedule(projectWithAudio({ masterInserts: [delay] }));
    expect(schedule.masterInserts).toEqual([delay]);
    expect(schedule.durationSeconds).toBeGreaterThan(plain.durationSeconds);
  });

  it("runs grouped tracks through their group, but not in stems", () => {
    const { committed: project } = projectReducer(createInitialStore(projectWithAudio()), {
      type: "SAVE_TRACK_GROUP",
      group: { id: "group", name: "Group" },
      trackIds: ["trk-midi"],
    });
    const groups = project.groups.map((group) => ({
      ...group,
      inserts: [createTrackInsert("delay")],
    }));
    const plain = buildBounceSchedule(projectWithAudio());
    const song = buildBounceSchedule({ ...project, groups });
    expect(song.groups).toEqual(groups);
    expect(song.channels.find(({ trackId }) => trackId === "trk-midi")?.groupId).toBe("group");
    expect(song.durationSeconds).toBeGreaterThan(plain.durationSeconds);

    const stem = buildBounceSchedule(
      { ...project, groups },
      { includeTrackIds: ["trk-midi"], ignoreMixAudibility: true, applyMaster: false },
    );
    expect(stem.groups).toEqual([]);
    expect(stem.channels[0]?.groupId).toBeUndefined();
  });

  it("plays tracks into the shared effects they use, but not in stems", () => {
    const [used, unused, muted] = ["used", "unused", "muted"].map((id) => ({
      ...createSharedEffect("delay", []),
      id,
      mute: id === "muted",
    }));
    const plain = projectWithAudio();
    const project = {
      ...plain,
      tracks: plain.tracks.map((track) => ({ ...track, sends: { used: 0.5, muted: 0.5 } })),
      sharedEffects: [used!, unused!, muted!],
    };
    const song = buildBounceSchedule(project);
    expect(song.sharedEffects).toEqual([used]);
    expect(song.channels[0]?.sends).toEqual({ used: 0.5, muted: 0.5 });
    expect(song.durationSeconds).toBeGreaterThan(buildBounceSchedule(plain).durationSeconds);

    const stem = buildBounceSchedule(project, { applyMaster: false });
    expect(stem.sharedEffects).toEqual([]);
    expect(stem.channels[0]?.sends).toBeUndefined();
  });

  it("can render pre-master schedules for stems", () => {
    const masterInserts = [createTrackInsert("delay")];
    const schedule = buildBounceSchedule(projectWithAudio({ masterVolume: 0.4, masterInserts }), {
      includeTrackIds: ["trk-midi"],
      ignoreMixAudibility: true,
      applyMaster: false,
    });

    expect(schedule.masterVolume).toBe(1);
    expect(schedule.masterInserts).toEqual([]);
    expect(schedule.channels.map(({ trackId, volume, pan }) => ({ trackId, volume, pan }))).toEqual([
      { trackId: "trk-midi", volume: 1, pan: 0.25 },
    ]);
    expect(schedule.channels[0]?.inserts).toEqual(createDefaultTrackInserts());
  });

  it("schedules stretch clips with stretch timing and live parity", () => {
    const project = projectWithStretchAudio();
    const clip = stretchAudioClip({ startBeat: 4, durationBeats: 16, sourceOffsetBeats: 2 });
    const schedule = buildBounceSchedule(project);
    const event = schedule.audioEvents[0]!;

    expect(event.playbackRate).toBeGreaterThan(1);
    expect(event.outputDurationSeconds).toBeLessThanOrEqual(event.requestedOutputDurationSeconds);

    const projectEndBeat = project.lengthBars * barBeats(project.timeSignature);
    const liveEvent = audioLookaheadScheduleEvent(
      clip.startBeat,
      clip.durationBeats,
      0,
      0,
      projectEndBeat,
      projectEndBeat,
      false,
      null,
    );
    expect(liveEvent).not.toBeNull();
    const expected = computeAudioClipPlaybackTiming({
      sourceOffsetBeats: clip.sourceOffsetBeats,
      timelineOffsetBeats: liveEvent!.timelineOffsetBeats,
      playDurationBeats: liveEvent!.playDurationBeats,
      projectTempoBpm: project.tempo,
      alignment: clip.alignment,
    });

    expect(event.sourceOffsetSeconds).toBeCloseTo(expected.sourceOffsetSeconds, 6);
    expect(event.outputDurationSeconds).toBeCloseTo(expected.outputDurationSeconds, 6);
    expect(event.requestedOutputDurationSeconds).toBeCloseTo(
      expected.requestedOutputDurationSeconds,
      6,
    );
    expect(event.playbackRate).toBeCloseTo(expected.playbackRate, 8);
    expect(timingWithinLiveBounceParity(expected, {
      sourceOffsetSeconds: event.sourceOffsetSeconds,
      sourceDurationSeconds: event.sourceDurationSeconds,
      requestedOutputDurationSeconds: event.requestedOutputDurationSeconds,
      outputDurationSeconds: event.outputDurationSeconds,
      playbackRate: event.playbackRate,
      playbackRateLimited: event.playbackRateLimited,
      isReversed: event.isReversed,
    })).toBe(true);
  });

  it("caps bounce stretch output when source tail is shorter than requested timeline", () => {
    const tailAlignment = {
      requestedDurationSeconds: 8,
      sourceDurationSeconds: 9,
      requestedDurationBeats: 16,
      driftMs: 1000,
      driftBeats: 1,
      tempoBpm: 128,
      mode: "stretch" as const,
      sourceSecondsPerBeat: 9 / 16,
    };
    const project = projectWithStretchAudio();
    const clip = stretchAudioClip({
      startBeat: 0,
      durationBeats: 4,
      sourceOffsetBeats: 14,
      alignment: tailAlignment,
    });
    const schedule = buildBounceSchedule({
      ...project,
      tempo: 128,
      tracks: [
        {
          id: "trk-audio",
          name: "Vocals",
          kind: "audio",
          mute: false,
          solo: false,
          volume: 1,
          pan: 0,
          locked: false,
          inserts: createDefaultTrackInserts(),
          automation: createDefaultTrackAutomation(),
          clips: [clip],
        },
      ],
    });
    const event = schedule.audioEvents[0]!;
    const playbackRate = (9 / 16) / (60 / 128);
    const remainingSourceSeconds = 9 - 14 * (9 / 16);
    const requestedOutputSeconds = 4 * (60 / 128);

    expect(event.requestedOutputDurationSeconds).toBeCloseTo(requestedOutputSeconds, 5);
    expect(event.outputDurationSeconds).toBeCloseTo(
      remainingSourceSeconds / playbackRate,
      5,
    );
    expect(event.outputDurationSeconds).toBeLessThan(event.requestedOutputDurationSeconds);
    expect(event.sourceDurationSeconds).toBeCloseTo(remainingSourceSeconds, 5);
  });

  it("schedules muted tracks when ignoreMixAudibility is true", () => {
    const schedule = buildBounceSchedule(
      projectWithAudio({
        tracks: [
          {
            id: "trk-audio",
            name: "Vocals",
            kind: "audio",
            mute: true,
            solo: false,
            volume: 0.8,
            pan: -0.25,
            locked: false,
            inserts: createDefaultTrackInserts(),
            automation: createDefaultTrackAutomation(),
            clips: [silentAudioClip()],
          },
          {
            id: "trk-midi",
            name: "Bass",
            kind: "midi",
            instrumentId: "sub-bass",
            mute: false,
            solo: false,
            volume: 1,
            pan: 0.25,
            locked: false,
            inserts: createDefaultTrackInserts(),
            automation: createDefaultTrackAutomation(),
            clips: [
              {
                id: "clip-bass",
                trackId: "trk-midi",
                name: "Bass",
                startBeat: 0,
                durationBeats: 4,
                locked: false,
                notes: [
                  {
                    id: "n1",
                    pitch: 36,
                    startBeat: 0,
                    durationBeats: 1,
                    velocity: 100,
                  },
                ],
              },
            ],
          },
        ],
      }),
      { ignoreMixAudibility: true },
    );
    expect(schedule.channels.map((channel) => channel.trackId)).toEqual([
      "trk-audio",
      "trk-midi",
    ]);
    expect(schedule.audioEvents).toHaveLength(1);
    expect(schedule.midiEvents).toHaveLength(1);
  });

  it("deep-clones channel inserts and extends duration for enabled reverb tails", () => {
    const inserts = [
      { ...createTrackInsert("reverb"), preDelaySeconds: 0.02, decaySeconds: 1.5 },
    ];

    const base = projectWithAudio();
    const project: Project = {
      ...base,
      tracks: [
        {
          ...(base.tracks[0] as Extract<(typeof base.tracks)[number], { kind: "audio" }>),
          inserts,
        },
        base.tracks[1]!,
      ],
    };

    const schedule = buildBounceSchedule(project);
    const baseDuration = (8 / project.tempo) * 60;
    expect(schedule.effectTailSeconds).toBeCloseTo(1.52, 5);
    expect(schedule.durationSeconds).toBeCloseTo(baseDuration + 1.52, 5);
    expect(schedule.channels[0]?.inserts).toEqual(inserts);
    expect(schedule.channels[0]?.inserts).not.toBe(inserts);
  });

  it("expands looped audio clips into repeated bounce events", () => {
    const base = projectWithAudio();
    const audioTrack = base.tracks[0] as Extract<(typeof base.tracks)[number], { kind: "audio" }>;
    const clip = audioTrack.clips[0]!;
    const loopedProject: Project = {
      ...base,
      lengthBars: 4,
      tracks: [
        {
          ...audioTrack,
          clips: [
            {
              ...clip,
              startBeat: 0,
              durationBeats: 10,
              loopLengthBeats: 4,
            },
          ],
        },
        base.tracks[1]!,
      ],
    };

    const schedule = buildBounceSchedule(loopedProject);
    const secondsPerBeat = 60 / loopedProject.tempo;
    expect(schedule.audioEvents).toHaveLength(3);
    expect(schedule.audioEvents.map((event) => event.startSeconds)).toEqual([
      0,
      4 * secondsPerBeat,
      8 * secondsPerBeat,
    ]);
    expect(schedule.audioEvents.map((event) => event.outputDurationSeconds)).toEqual([
      4 * secondsPerBeat,
      4 * secondsPerBeat,
      2 * secondsPerBeat,
    ]);
  });
});
