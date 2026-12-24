import { DEMO_PROJECT, type Track } from "@composer/song";
import { createTrackInsert } from "@composer/song/track-inserts";
import { describe, expect, it } from "vitest";

import { canPlayNatively, nativeAudioEvents, nativeRegion, nativeSongSettings } from "./native-score";
import { audioClip, audioSong } from "./native-test-song";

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

describe("canPlayNatively", () => {
  it("takes a song of audio clips", () => {
    expect(canPlayNatively(audioSong())).toBe(true);
  });

  it("leaves notes, devices and automation to the browser", () => {
    expect(canPlayNatively(withTrack(midiTrack))).toBe(false);
    expect(canPlayNatively(audioSong({ inserts: [compressor] }))).toBe(false);
    expect(canPlayNatively(audioSong({}, { masterInserts: [compressor] }))).toBe(false);
    expect(canPlayNatively(audioSong({ automation: [volumeLane(true)] }))).toBe(false);
  });

  it("looks past what is switched off or can't be heard", () => {
    const muted = withTrack(midiTrack);
    muted.tracks[1] = { ...muted.tracks[1]!, mute: true };
    expect(canPlayNatively(muted)).toBe(true);
    expect(canPlayNatively(audioSong({ inserts: [{ ...compressor, bypass: true }] }))).toBe(true);
    expect(canPlayNatively(audioSong({ automation: [volumeLane(false)] }))).toBe(true);
  });
});

describe("the score", () => {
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
    expect(nativeSongSettings(song, 16, null).tracks).toEqual([
      { gain: 0, pan: -0.25, group: null },
    ]);
  });

  it("has the mix, the end, the cycle and a click on every beat", () => {
    const group = { ...DEMO_PROJECT.groups[0]!, id: "group", volume: 0.7, mute: false, solo: false };
    const song = audioSong({ groupId: "group" }, { groups: [group], masterVolume: 0.9 });
    const settings = nativeSongSettings(song, 16, { startBeat: 4, endBeat: 8 });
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
