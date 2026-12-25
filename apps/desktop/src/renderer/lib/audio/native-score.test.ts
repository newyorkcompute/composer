import type { TrackAutomationTarget } from "@composer/song/automation-targets";
import { DEMO_PROJECT, type Project, type Track } from "@composer/song";
import { createSharedEffect } from "@composer/song/shared-effects";
import { createTrackInsert } from "@composer/song/track-inserts";
import { describe, expect, it } from "vitest";

import {
  canPlayNatively,
  nativeAudioEvents,
  nativeRegion,
  nativeSongSettings,
  type NativeContext,
} from "./native-score";
import { audioClip, audioSong, pluginSong } from "./native-test-song";

const midiTrack = DEMO_PROJECT.tracks.find(
  (track) => track.kind === "midi" && track.clips.some(({ notes }) => notes.length > 0),
)!;
const withTrack = (track: Track) => {
  const song = audioSong();
  return {
    ...song,
    lengthBars: DEMO_PROJECT.lengthBars,
    tracks: [...song.tracks, { ...track, solo: false, mute: false }],
  };
};
const lane = (target: TrackAutomationTarget, ...points: [beat: number, value: number][]) => ({
  target,
  enabled: true,
  interpolation: "linear" as const,
  points: points.map(([beat, value], index) => ({ id: `ap-${index}`, beat, value })),
});

const canPlay = (song: Project) => canPlayNatively(song, (name) => name === "Serum");

describe("canPlayNatively", () => {
  it("takes a song of audio clips", () => {
    expect(canPlay(audioSong())).toBe(true);
  });

  it("takes devices on tracks and on the whole mix", () => {
    const [chorus, compressor] = [createTrackInsert("chorus"), createTrackInsert("compressor")];
    expect(canPlay(audioSong({ inserts: [chorus, compressor] }, { masterInserts: [chorus] }))).toBe(true);
  });

  it("leaves the notes of built-in instruments to the browser", () => {
    expect(canPlay(withTrack(midiTrack))).toBe(false);
  });

  it("takes notes for a plugin that is there", () => {
    expect(canPlay(pluginSong())).toBe(true);
    expect(canPlay(pluginSong({ name: "Massive" }))).toBe(false);
  });

  it("looks past what can't be heard", () => {
    const muted = withTrack(midiTrack);
    muted.tracks[1] = { ...muted.tracks[1]!, mute: true };
    expect(canPlay(muted)).toBe(true);
  });
});

const context: NativeContext = {
  sampleRate: 48_000,
  pluginIdOf: (trackId) => (trackId === "lead" ? 7 : undefined),
  deviceIdOf: (channelId) => (channelId === "track" ? 1 : 2),
};
const noPlugin: NativeContext = { ...context, pluginIdOf: () => undefined };

describe("the score", () => {
  it("has the notes of tracks with a plugin", () => {
    const settings = nativeSongSettings(pluginSong(), 16, null, context);
    expect(settings.tracks[1]).toMatchObject({ pluginId: 7 });
    expect(settings.notes).toEqual([
      { track: 1, startSeconds: 0.5, durationSeconds: 1, pitch: 60, velocity: 1 },
    ]);
    expect(nativeSongSettings(pluginSong(), 16, null, noPlugin).notes).toEqual([]);
  });

  it("has the devices that are on, with their settings in the order of the knobs", () => {
    const tremolo = { ...createTrackInsert("tremolo", "a"), rateHz: 2, depth: 0.5, spread: 0.25 };
    const off = { ...createTrackInsert("chorus", "b"), bypass: true };
    const song = audioSong({ inserts: [off, tremolo] }, { masterInserts: [tremolo] });
    const { tracks, masterDevices } = nativeSongSettings(song, 16, null, context);
    const device = { type: "tremolo", settings: [2, 0.5, 0.25] };
    expect(tracks[0]!.devices).toEqual([{ ...device, id: 1 }]);
    expect(masterDevices).toEqual([{ ...device, id: 2 }]);
  });

  it("gives each cut of a filter its own resonance, and none to one that is open", () => {
    const filter = { ...createTrackInsert("filter"), highCutHz: 1000, resonanceDb: 9 };
    const { tracks } = nativeSongSettings(audioSong({ inserts: [filter] }), 16, null, context);
    expect(tracks[0]!.devices[0]!.settings).toEqual([20, -3, 1000, 6]);
  });

  it("moves the volume, the pan and the knobs of a track along its curves", () => {
    const filter = { ...createTrackInsert("filter", "a"), highCutHz: 1000 };
    const song = audioSong({
      inserts: [filter],
      automation: [
        lane("track.volume", [2, 1], [4, 0]),
        { ...lane("track.pan", [0, 1]), enabled: false },
        lane("insert:filter:lowCutHz:a", [0, 100], [4, 400]),
      ],
    });
    const [track] = nativeSongSettings(song, 16, null, context).tracks;
    expect(track!.gain).toEqual({
      base: 0.5,
      points: [
        { atSeconds: 0, value: 0.5, shape: "set" },
        { atSeconds: 1, value: 1, shape: "set" },
        { atSeconds: 2, value: 0, shape: "linear" },
      ],
    });
    expect(track!.pan).toBe(-0.25);
    const [lowCut, , highCut] = track!.devices[0]!.settings;
    expect(lowCut).toMatchObject({
      base: 20,
      points: [{ value: 100 }, { atSeconds: 2, value: 400, shape: "exponential" }, { value: 400 }],
    });
    expect(highCut).toBe(1000);

    const muted = { ...song, tracks: [{ ...song.tracks[0]!, mute: true }] };
    expect(nativeSongSettings(muted, 16, null, context).tracks[0]!.gain).toBe(0);
  });

  it("lets a track and a group wait for devices that play late", () => {
    const limiter = createTrackInsert("limiter");
    const group = { ...DEMO_PROJECT.groups[0]!, id: "group", inserts: [limiter] };
    const song = audioSong({ inserts: [limiter] }, { groups: [group], masterInserts: [limiter] });
    const [late] = song.tracks;
    const inGroup = { ...late!, id: "in-group", groupId: "group", inserts: [] };
    const { tracks, groups, latencySeconds } = nativeSongSettings(
      { ...song, tracks: [late!, inGroup, { ...inGroup, id: "alone", groupId: undefined }] },
      16,
      null,
      context,
    );
    expect(tracks.map(({ holdBackSeconds }) => holdBackSeconds)).toEqual([0, 0, 0.005]);
    expect(groups[0]!.holdBackSeconds).toBe(0);
    expect(latencySeconds).toBeCloseTo(0.01);
  });

  it("sends tracks and groups to shared effects, in time with each other", () => {
    const limiter = createTrackInsert("limiter");
    const reverb = createSharedEffect("reverb", []);
    const muted = { ...createSharedEffect("delay", []), mute: true };
    const sends = { [reverb.id]: 0.25 };
    const group = { ...DEMO_PROJECT.groups[0]!, id: "group", inserts: [], sends };
    const song = audioSong(
      { inserts: [limiter], sends: { ...sends, [muted.id]: 1, gone: 1 } },
      { groups: [group], sharedEffects: [muted, reverb] },
    );
    expect(canPlay(song)).toBe(true);
    const settings = nativeSongSettings(song, 16, null, context);
    expect(settings.effects).toMatchObject([
      { gain: 0, devices: [{ type: "delay" }] },
      { gain: reverb.volume, devices: [{ type: "reverb" }], holdBackSeconds: 0 },
    ]);
    // The limiter makes the track late, so the group waits on its way into the reverb.
    expect(settings.tracks[0]!.sends).toEqual([
      { effect: 0, gain: 1, holdBackSeconds: 0 },
      { effect: 1, gain: 0.125, holdBackSeconds: 0 },
    ]);
    expect(settings.groups[0]!.sends).toEqual([{ effect: 1, gain: 0.125, holdBackSeconds: 0.005 }]);
  });

  it("places a clip in seconds, with its gain and fades", () => {
    const clip = audioClip("clip", { startBeat: 2, gain: 0.5, fadeInBeats: 1 });
    const [event] = nativeAudioEvents(audioSong({ clips: [clip] }));
    expect(nativeRegion(event!, 9)).toMatchObject({
      audioId: 9,
      startSeconds: 1,
      durationSeconds: 2,
      offsetSeconds: 0,
      isReversed: false,
      initialGain: 0,
    });
    const { points } = nativeRegion(event!, 9);
    expect(points[0]!.atSeconds).toBeGreaterThan(0);
    expect(points.find(({ gain }) => gain === 0.5)?.atSeconds).toBeCloseTo(0.5);
  });

  it("keeps muted tracks, silent, so that they can be unmuted at once", () => {
    const song = audioSong({ mute: true });
    expect(nativeAudioEvents(song)).toHaveLength(1);
    expect(nativeSongSettings(song, 16, null, noPlugin).tracks).toEqual([
      { gain: 0, pan: -0.25, group: null, devices: [], holdBackSeconds: 0, sends: [] },
    ]);
  });

  it("has the mix, the end, the cycle and a click on every beat", () => {
    const group = { ...DEMO_PROJECT.groups[0]!, id: "group", inserts: [], volume: 0.7, mute: false, solo: false };
    const song = audioSong({ groupId: "group" }, { groups: [group], masterVolume: 0.9 });
    const settings = nativeSongSettings(song, 16, { startBeat: 4, endBeat: 8 }, noPlugin);
    expect(settings).toMatchObject({
      secondsPerBeat: 0.5,
      endSeconds: 8,
      cycle: { startSeconds: 2, endSeconds: 4 },
      masterGain: 0.9,
      groups: [{ gain: 0.7, devices: [], holdBackSeconds: 0 }],
      masterDevices: [],
      tracks: [{ gain: 0.5, pan: -0.25, group: 0 }],
    });
    expect(settings.clicks).toHaveLength(16);
    expect(settings.clicks[4]).toEqual({ atSeconds: 2, isAccent: true });
  });
});
