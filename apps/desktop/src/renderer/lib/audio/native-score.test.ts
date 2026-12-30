import type { TrackAutomationTarget } from "@composer/song/automation-targets";
import { DEMO_PROJECT } from "@composer/song";
import { createSharedEffect } from "@composer/song/shared-effects";
import { drawAutomationPoints } from "@composer/song/track-automation";
import { createPluginInsert, createTrackInsert, withSidechain } from "@composer/song/track-inserts";
import { describe, expect, it } from "vitest";

import {
  nativeAudioEvents,
  nativeRegion,
  nativeSongSettings,
  type NativeContext,
} from "./native-score";
import { audioClip, audioSong, pluginSong } from "./native-test-song";

const lane = (target: TrackAutomationTarget, ...points: [beat: number, value: number][]) => ({
  target,
  enabled: true,
  interpolation: "linear" as const,
  points: points.map(([beat, value], index) => ({ id: `ap-${index}`, beat, value })),
});

const context: NativeContext = {
  sampleRate: 48_000,
  instrumentIdOf: (trackId) => (trackId === "lead" ? 7 : undefined),
  pluginAt: () => null,
  deviceIdOf: (channelId) => (channelId === "track" ? 1 : 2),
};

describe("the score", () => {
  it("has the notes, and what plays them", () => {
    const settings = nativeSongSettings(pluginSong(), 16, null, context);
    expect(settings.tracks[1]).toMatchObject({ instrumentId: 7 });
    expect(settings.notes).toEqual([
      { track: 1, startSeconds: 0.5, durationSeconds: 1, pitch: 60, velocity: 1 },
    ]);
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
    expect(tracks[0]!.devices).toMatchObject([{ settings: [20, -3, 1000, 6] }]);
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
    const [filterDevice] = track!.devices;
    if (filterDevice?.type === "plugin") throw new Error("not a filter");
    const [lowCut, , highCut] = filterDevice!.settings;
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
    const group = { ...DEMO_PROJECT.groups[0]!, id: "group", automation: [], inserts: [limiter] };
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
    const group = { ...DEMO_PROJECT.groups[0]!, id: "group", automation: [], inserts: [], sends };
    const song = audioSong(
      { inserts: [limiter], sends: { ...sends, [muted.id]: 1, gone: 1 } },
      { groups: [group], sharedEffects: [muted, reverb] },
    );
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

  it("lets the rest of the song wait for an instrument that sounds late", () => {
    const late: NativeContext = {
      ...context,
      pluginAt: ({ channelId }) => (channelId === "lead" ? { id: 7, latencySeconds: 0.02 } : null),
    };
    const settings = nativeSongSettings(pluginSong(), 16, null, late);
    expect(settings.latencySeconds).toBe(0.02);
    expect(settings.tracks.map((track) => track.holdBackSeconds)).toEqual([0.02, 0]);
  });

  it("moves the chosen knobs of plugins, but not of what stands in for one", () => {
    const knob = { id: 5, name: "Cutoff", value: 0.25 };
    const effect = { ...createPluginInsert("Echo", "echo"), knobs: [{ ...knob, value: 1 }] };
    const song = pluginSong(
      { name: "Serum", knobs: [knob, { ...knob, id: 6 }] },
      {
        inserts: [effect],
        automation: drawAutomationPoints([], "knob:5:", [
          { beat: 0, value: 0.5 },
          { beat: 2, value: 1 },
        ]).automation,
      },
    );
    const loaded: NativeContext = { ...context, pluginAt: () => ({ id: 7, latencySeconds: 0 }) };
    const [, lead] = nativeSongSettings(song, 16, null, loaded).tracks;
    expect(lead!.instrumentKnobs).toEqual([
      {
        id: 5,
        setting: {
          base: 0.25,
          points: [
            { atSeconds: 0, value: 0.5, shape: "set" },
            { atSeconds: 1, value: 1, shape: "linear" },
          ],
        },
      },
      { id: 6, setting: 0.25 },
    ]);
    expect(lead!.devices).toMatchObject([{ type: "plugin", knobs: [{ id: 5, setting: 1 }] }]);
    expect(nativeSongSettings(song, 16, null, context).tracks[1]!.instrumentKnobs).toBeUndefined();
  });

  it("has the effect plugins that are loaded, and lets the rest of the song wait for them", () => {
    const inserts = ["first", "second", "missing"].map((name) => createPluginInsert(name, name));
    const loaded: NativeContext = {
      ...context,
      pluginAt: ({ channelId, insertId }) => {
        if (channelId !== "lead") return null;
        if (insertId === undefined) return { id: 7, latencySeconds: 0.02 };
        return insertId === "missing" ? null : { id: insertId === "first" ? 8 : 9, latencySeconds: 0.01 };
      },
    };
    const settings = nativeSongSettings(pluginSong(undefined, { inserts }), 16, null, loaded);
    // What plays along with the song has to know how late the sound is by then.
    expect(settings.tracks[1]!.devices).toEqual([
      { id: 2, type: "plugin", pluginId: 8, knobs: [], lateSeconds: 0.02 },
      { id: 2, type: "plugin", pluginId: 9, knobs: [], lateSeconds: 0.03 },
    ]);
    expect(settings.latencySeconds).toBeCloseTo(0.04);
    expect(settings.tracks[0]!.holdBackSeconds).toBeCloseTo(0.04);
  });

  it("lines a plugin up with the track that it listens to", () => {
    const duck = withSidechain([createPluginInsert("Kickstart", "duck")], "duck", "track");
    const song = pluginSong(undefined, { inserts: duck });
    const loaded = (instrument: number, isThere = true): NativeContext => ({
      ...context,
      pluginAt: ({ channelId, insertId }) => {
        if (channelId !== "lead") return null;
        if (insertId === undefined) return { id: 7, latencySeconds: instrument };
        return isThere ? { id: 8, latencySeconds: 0.01 } : null;
      },
    });
    const sidechainOf = (project: typeof song, contextOf = loaded(0.02)) =>
      nativeSongSettings(project, 16, null, contextOf).tracks[1]!.devices;
    // The kick waits for the late instrument.
    expect(sidechainOf(song)).toMatchObject([
      { lateSeconds: 0.02, sidechain: { track: 0, aheadSeconds: 0.02 } },
    ]);
    // A late kick makes the instrument wait, and then the rest of the song.
    const lateKick = {
      ...song,
      tracks: [{ ...song.tracks[0]!, inserts: [createTrackInsert("limiter")] }, song.tracks[1]!],
    };
    const settings = nativeSongSettings(lateKick, 16, null, loaded(0));
    expect(settings.tracks[1]!.devices).toMatchObject([
      { lateSeconds: 0.005, sidechain: { track: 0, aheadSeconds: -0.005 } },
    ]);
    expect(settings.latencySeconds).toBeCloseTo(0.015);
    expect(settings.tracks[0]!.holdBackSeconds).toBeCloseTo(0.01);
    // Without the plugin nothing listens, and without the track there is nothing to hear.
    expect(sidechainOf(song, loaded(0.02, false))).toEqual([]);
    const gone = pluginSong(undefined, { inserts: withSidechain(duck, "duck", "gone") });
    expect(sidechainOf(gone)).toMatchObject([{ sidechain: undefined }]);
  });

  it("lines a compressor up with the track that it listens to", () => {
    const listening = withSidechain([createTrackInsert("compressor", "duck")], "duck", "track");
    const devicesFor = (inserts: typeof listening) =>
      nativeSongSettings(pluginSong(undefined, { inserts }), 16, null, context).tracks[1]!.devices;
    expect(devicesFor(listening)).toMatchObject([
      { type: "ducker", sidechain: { track: 0, aheadSeconds: 0 } },
    ]);
    expect(devicesFor([createTrackInsert("limiter"), ...listening])).toMatchObject([
      { type: "limiter" },
      { type: "ducker", sidechain: { track: 0, aheadSeconds: 0.005 } },
    ]);
    expect(devicesFor(withSidechain(listening, "duck", "gone"))).toMatchObject([
      { type: "ducker", sidechain: undefined },
    ]);
    expect(devicesFor(withSidechain(listening, "duck", undefined))).toMatchObject([
      { type: "compressor", sidechain: undefined },
    ]);
  });

  it("keeps muted tracks, silent, so that they can be unmuted at once", () => {
    const song = audioSong({ mute: true });
    expect(nativeAudioEvents(song)).toHaveLength(1);
    expect(nativeSongSettings(song, 16, null, context).tracks).toEqual([
      { gain: 0, pan: -0.25, group: null, devices: [], holdBackSeconds: 0, sends: [] },
    ]);
  });

  it("has the mix, the end, the cycle and a click on every beat", () => {
    const group = { ...DEMO_PROJECT.groups[0]!, id: "group", automation: [], inserts: [], volume: 0.7, mute: false, solo: false };
    const song = audioSong({ groupId: "group" }, { groups: [group], masterVolume: 0.9 });
    const settings = nativeSongSettings(song, 16, { startBeat: 4, endBeat: 8 }, context);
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
