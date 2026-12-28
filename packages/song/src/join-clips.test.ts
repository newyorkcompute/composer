import { describe, expect, it } from "vitest";
import { splitAudioClipAtBeat, splitMidiClipAtBeat } from "./clip-edit";
import { reverseAudioClip } from "./clip-reverse";
import { joinMidiClips, rejoinAudioClips } from "./join-clips";
import { addMidiClipTake, selectMidiClipTake } from "./midi-clip-takes";
import { DEFAULT_AUDIO_CLIP_FIELDS, type AudioClip, type MidiClip, type MidiNote } from "./types";

const note = (id: string, startBeat: number, durationBeats = 1): MidiNote => ({
  id,
  pitch: 60,
  startBeat,
  durationBeats,
  velocity: 100,
});

const midiClip = (changes: Partial<MidiClip>): MidiClip => ({
  id: "midi",
  trackId: "track",
  name: "Riff",
  startBeat: 0,
  durationBeats: 4,
  notes: [],
  locked: false,
  ...changes,
});

const audioClip = (changes: Partial<AudioClip> = {}): AudioClip => ({
  ...DEFAULT_AUDIO_CLIP_FIELDS,
  id: "audio",
  trackId: "track",
  name: "Loop",
  startBeat: 2,
  durationBeats: 8,
  assetPath: "assets/loop.wav",
  sourceOffsetBeats: 1,
  locked: false,
  ...changes,
});

describe("joinMidiClips", () => {
  it("keeps every note in its place, across a gap and in any order", () => {
    const first = midiClip({ notes: [note("a", 0)], color: "#123456" });
    const last = midiClip({ id: "last", startBeat: 8, name: "Later", notes: [note("b", 9)] });
    expect(joinMidiClips([last, first])).toEqual(
      midiClip({
        durationBeats: 12,
        color: "#123456",
        notes: [note("a", 0), note("b", 9)],
      }),
    );
  });

  it("writes out loops", () => {
    const looped = midiClip({ loopLengthBeats: 2, notes: [note("a", 0)] });
    const joined = joinMidiClips([looped, midiClip({ id: "next", startBeat: 4 })]);
    expect(joined.loopLengthBeats).toBeUndefined();
    expect(joined.notes.map(({ startBeat }) => startBeat)).toEqual([0, 2]);
  });

  it("puts the takes of a split clip back together, and drops takes that only one clip has", () => {
    const clip = addMidiClipTake(midiClip({ notes: [note("a", 1), note("b", 3)] }), [note("c", 2)]);
    const { left, right } = splitMidiClipAtBeat(clip, 2)!;
    const joined = joinMidiClips([left, right]);
    expect(joined.notes.map(({ startBeat }) => startBeat)).toEqual([2]);
    expect(selectMidiClipTake(joined, 1).notes.map(({ startBeat }) => startBeat)).toEqual([1, 3]);

    const mixed = joinMidiClips([clip, midiClip({ id: "next", startBeat: 4 })]);
    expect([mixed.take, mixed.otherTakes]).toEqual([undefined, undefined]);
  });
});

describe("rejoinAudioClips", () => {
  const faded = { gain: 0.5, fadeInBeats: 1, fadeOutBeats: 2, pitchSemitones: 3 };
  it.each([
    ["a plain clip", audioClip()],
    ["a clip with fades, volume and pitch", audioClip(faded)],
    ["a reversed clip", reverseAudioClip(audioClip(), 12)],
    ["a loop", audioClip({ loopLengthBeats: 2 })],
  ])("undoes every split of %s", (_, clip) => {
    // Inside the fades, on a loop point, off the grid, and where a loop is cut mid-pass.
    for (const beat of [2.5, 4, 5 + 1 / 3, 6, 9]) {
      const { left, right, trailing } = splitAudioClipAtBeat(clip, beat)!;
      const joined = rejoinAudioClips([right, left, ...(trailing ? [trailing] : [])]);
      expect(joined, `split at ${beat}`).toMatchObject({
        id: clip.id,
        startBeat: clip.startBeat,
        loopLengthBeats: clip.loopLengthBeats,
        sourceOffsetBeats: clip.sourceOffsetBeats,
        fadeInBeats: clip.fadeInBeats,
        fadeOutBeats: clip.fadeOutBeats,
      });
      expect(joined!.durationBeats).toBeCloseTo(clip.durationBeats, 9);
    }
  });

  it("turns two passes of the same audio into a loop", () => {
    const next = audioClip({ id: "next", startBeat: 10 });
    expect(rejoinAudioClips([audioClip(), next])).toMatchObject({
      durationBeats: 16,
      loopLengthBeats: 8,
    });
  });

  it.each([
    ["moved apart", { startBeat: 7 }],
    ["overlapping", { startBeat: 5 }],
    ["playing another part of the file", { sourceOffsetBeats: 2 }],
    ["at another volume", { gain: 0.5 }],
    ["fading in", { fadeInBeats: 1 }],
    ["of another file", { assetPath: "assets/other.wav" }],
  ])("leaves clips that need new audio when the second is %s", (_, changes) => {
    const { left, right } = splitAudioClipAtBeat(audioClip(), 6)!;
    expect(rejoinAudioClips([left, right])).not.toBeNull();
    expect(rejoinAudioClips([left, { ...right, ...changes }])).toBeNull();
  });
});
