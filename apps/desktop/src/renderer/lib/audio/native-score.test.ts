import { DEMO_PROJECT, type Project, type Track } from "@composer/song";
import { createTrackInsert } from "@composer/song/track-inserts";
import { describe, expect, it } from "vitest";

import { canPlayNatively, nativeAudioEvents, nativeRegion, nativeSongSettings } from "./native-score";
import { audioClip, audioSong, pluginSong } from "./native-test-song";

const compressor = createTrackInsert("compressor");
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
const volumeLane = (enabled: boolean) => ({
  target: "track.volume" as const,
  enabled,
  interpolation: "linear" as const,
  points: [{ id: "ap-1", beat: 0, value: 1 }],
});

const canPlay = (song: Project) => canPlayNatively(song, (name) => name === "Serum");

describe("canPlayNatively", () => {
  it("takes a song of audio clips", () => {
    expect(canPlay(audioSong())).toBe(true);
  });

  it("leaves notes, devices and automation to the browser", () => {
    expect(canPlay(withTrack(midiTrack))).toBe(false);
    expect(canPlay(audioSong({ inserts: [compressor] }))).toBe(false);
    expect(canPlay(audioSong({}, { masterInserts: [compressor] }))).toBe(false);
    expect(canPlay(audioSong({ automation: [volumeLane(true)] }))).toBe(false);
  });

  it("takes notes for a plugin that is there", () => {
    expect(canPlay(pluginSong())).toBe(true);
    expect(canPlay(pluginSong({ name: "Massive" }))).toBe(false);
  });

  it("looks past what is switched off or can't be heard", () => {
    const muted = withTrack(midiTrack);
    muted.tracks[1] = { ...muted.tracks[1]!, mute: true };
    expect(canPlay(muted)).toBe(true);
    expect(canPlay(audioSong({ inserts: [{ ...compressor, bypass: true }] }))).toBe(true);
    expect(canPlay(audioSong({ automation: [volumeLane(false)] }))).toBe(true);
  });
});

const noPlugin = () => undefined;

describe("the score", () => {
  it("has the notes of tracks with a plugin", () => {
    const settings = nativeSongSettings(pluginSong(), 16, null, (id) => (id === "lead" ? 7 : undefined));
    expect(settings.tracks[1]).toMatchObject({ pluginId: 7 });
    expect(settings.notes).toEqual([
      { track: 1, startSeconds: 0.5, durationSeconds: 1, pitch: 60, velocity: 1 },
    ]);
    expect(nativeSongSettings(pluginSong(), 16, null, noPlugin).notes).toEqual([]);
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
      { gain: 0, pan: -0.25, group: null },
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
      groupGains: [0.7],
      tracks: [{ gain: 0.5, pan: -0.25, group: 0 }],
    });
    expect(settings.clicks).toHaveLength(16);
    expect(settings.clicks[4]).toEqual({ atSeconds: 2, isAccent: true });
  });
});
