import { describe, expect, it } from "vitest";
import { moveToKey } from "./change-key";
import { EMPTY_PROJECT } from "./empty";
import { createEmptyAudioTrack, createEmptyMidiTrack } from "./helpers";
import { DEFAULT_AUDIO_CLIP_FIELDS, type Project, type Track } from "./types";

function midi(name: string, pitches: number[]): Track {
  const track = createEmptyMidiTrack(name);
  const notes = pitches.map((pitch, index) => ({
    id: `n${index}`,
    pitch,
    startBeat: index,
    durationBeats: 1,
    velocity: 100,
  }));
  const clip = { id: name, trackId: track.id, name, startBeat: 0, durationBeats: 8, notes, locked: false };
  return { ...track, clips: [clip] } as Track;
}

function audio(name: string, clipName = "take", pitchSemitones?: number): Track {
  const track = createEmptyAudioTrack(name);
  return {
    ...track,
    clips: [
      {
        ...DEFAULT_AUDIO_CLIP_FIELDS,
        id: name,
        trackId: track.id,
        name: clipName,
        startBeat: 0,
        durationBeats: 8,
        assetPath: "assets/a.wav",
        locked: false,
        pitchSemitones,
      },
    ],
  };
}

const song = (...tracks: Track[]): Project => ({ ...EMPTY_PROJECT, key: "C", scale: "major", tracks });
const pitches = ({ tracks }: Project) =>
  tracks.map(({ clips }) =>
    clips.map((clip) => ("notes" in clip ? clip.notes.map(({ pitch }) => pitch) : clip.pitchSemitones)),
  );

describe("moveToKey", () => {
  it("moves notes and audio by the same amount, the shortest way, and not the drums", () => {
    const before = song(midi("Piano", [60, 61]), midi("Drums", [36]), audio("Voice"));
    const up = moveToKey(before, { key: "E", scale: "major" });
    expect(up.project).toMatchObject({ key: "E", scale: "major" });
    expect(up.semitones).toBe(4);
    expect(pitches(up.project)).toEqual([[[64, 65]], [[36]], [4]]);
    expect(up.drumTracks.map(({ name }) => name)).toEqual(["Drums"]);

    const down = moveToKey(before, { key: "A", scale: "major" });
    expect(pitches(down.project)).toEqual([[[57, 58]], [[36]], [-3]]);
  });

  it("puts everything back when the key changes back", () => {
    const before = song(midi("Piano", [60]), audio("Voice"));
    const { project } = moveToKey(before, { key: "G", scale: "dorian" });
    expect(moveToKey(project, { key: "C", scale: "major" }).project).toEqual(before);
  });

  it("knows audio drums by the names of tracks and clips, or when told", () => {
    const tracks = [
      audio("DrumLoop_120"),
      audio("Audio 1", "Hi-hat loop"),
      audio("Chatter"),
      audio("Beat"),
    ];
    const { project } = moveToKey(song(...tracks), {
      key: "D",
      scale: "major",
      drumTrackIds: [tracks[3]!.id],
    });
    expect(pitches(project)).toEqual([[undefined], [undefined], [2], [undefined]]);
  });

  it("changes the scale of notes when there is no audio to clash with", () => {
    const tracks = [midi("Piano", [60, 64, 67, 71, 61]), audio("Drums")];
    const { project, notesChangedScale } = moveToKey(song(...tracks), {
      key: "D",
      scale: "naturalMinor",
    });
    // C E G B becomes D F A C, and the C# between the steps moves along.
    expect(pitches(project)[0]).toEqual([[62, 65, 69, 72, 63]]);
    expect(notesChangedScale).toBe(true);
  });

  it("moves everything together to fit the new scale when there is audio", () => {
    const before = song(midi("Piano", [60, 64]), audio("Voice"));
    const same = moveToKey(before, { key: "A", scale: "naturalMinor" });
    expect(same).toMatchObject({ semitones: 0, notesChangedScale: false });
    // E minor has the notes of G major.
    const { project } = moveToKey(before, { key: "E", scale: "naturalMinor" });
    expect(pitches(project)).toEqual([[[55, 59]], [-5]]);
  });

  it("stays inside what notes and audio can reach", () => {
    const before = song(midi("Piano", [126, 1]), audio("Voice", "take", 23));
    expect(pitches(moveToKey(before, { key: "D", scale: "major" }).project)).toEqual([
      [[116, 3]],
      [13],
    ]);
  });
});
