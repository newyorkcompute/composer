import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "@/lib/project";
import type { AudioClip, Project } from "@/lib/project";
import { buildBounceSchedule } from "./bounce-schedule";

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
    expect(schedule.channels).toEqual([
      { trackId: "trk-audio", volume: 0.8, pan: -0.25 },
      { trackId: "trk-midi", volume: 1, pan: 0.25 },
    ]);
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

  it("can render pre-master schedules for stems", () => {
    const schedule = buildBounceSchedule(projectWithAudio({ masterVolume: 0.4 }), {
      includeTrackIds: ["trk-midi"],
      ignoreMixAudibility: true,
      applyMasterVolume: false,
    });

    expect(schedule.masterVolume).toBe(1);
    expect(schedule.channels).toEqual([{ trackId: "trk-midi", volume: 1, pan: 0.25 }]);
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
});
