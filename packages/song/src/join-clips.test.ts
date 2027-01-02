import { describe, expect, it } from "vitest";
import { splitAudioClipAtBeat, splitMidiClipAtBeat } from "./clip-edit";
import { reverseAudioClip } from "./clip-reverse";
import { joinMidiClips, keepsCrossfades, rejoinAudioClips } from "./join-clips";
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

const join = (clips: MidiClip[]) => joinMidiClips(clips, 100)!;

describe("joinMidiClips", () => {
  it("keeps every note in its place, across a gap and in any order", () => {
    const first = midiClip({ notes: [note("a", 0)], color: "#123456" });
    const last = midiClip({ id: "last", startBeat: 8, name: "Later", notes: [note("b", 9)] });
    expect(join([last, first])).toEqual(
      midiClip({
        durationBeats: 12,
        color: "#123456",
        notes: [note("a", 0), note("b", 9)],
      }),
    );
  });

  it("writes out loops", () => {
    const looped = midiClip({ loopLengthBeats: 2, notes: [note("a", 0)] });
    const joined = join([looped, midiClip({ id: "next", startBeat: 4 })]);
    expect(joined.loopLengthBeats).toBeUndefined();
    expect(joined.notes.map(({ startBeat }) => startBeat)).toEqual([0, 2]);
  });

  it("leaves out a note that a loop's end cuts too short to save", () => {
    const looped = midiClip({ durationBeats: 4.00004, loopLengthBeats: 2, notes: [note("a", 0)] });
    const joined = join([looped, midiClip({ id: "next", startBeat: 8, notes: [note("b", 8)] })]);
    expect(joined.notes.map(({ startBeat }) => startBeat)).toEqual([0, 2, 8]);
  });

  it("puts the takes of a split clip back together, and drops takes that only one clip has", () => {
    const clip = addMidiClipTake(midiClip({ notes: [note("a", 1), note("b", 3)] }), [note("c", 2)]);
    const { left, right } = splitMidiClipAtBeat(clip, 2)!;
    const joined = join([left, right]);
    expect(joined.notes.map(({ startBeat }) => startBeat)).toEqual([2]);
    expect(selectMidiClipTake(joined, 1).notes.map(({ startBeat }) => startBeat)).toEqual([1, 3]);

    const mixed = join([clip, midiClip({ id: "next", startBeat: 4 })]);
    expect(mixed.otherTakes).toBeUndefined();
    // Not the take that only a part of it was.
    expect(mixed.take!.id).not.toBe(clip.take!.id);
  });

  it("tells takes from before they had ids apart by number", () => {
    const first = midiClip({ take: { number: 2 } });
    const next = midiClip({ id: "next", startBeat: 4, take: { number: 2 } });
    expect(join([first, next]).take).toEqual({ number: 2 });
    expect(join([first, { ...next, take: { number: 3 } }]).take!.id).toBeDefined();
    expect(join([midiClip({}), midiClip({ id: "next", startBeat: 4 })]).take).toBeUndefined();
  });
});

describe("joinMidiClips with too many notes", () => {
  const next = midiClip({ id: "next", startBeat: 1e6 });

  it("gives up before it writes out a loop", () => {
    const looped = midiClip({ durationBeats: 1e6, loopLengthBeats: 1e-3, notes: [note("a", 0, 1e-3)] });
    expect(joinMidiClips([looped, next], 100)).toBeNull();
  });

  it("counts the notes outside a clip, which play too", () => {
    const outside = midiClip({ notes: [note("a", 5), note("b", 6)] });
    expect(joinMidiClips([outside, next], 2)?.notes).toHaveLength(2);
    expect(joinMidiClips([outside, next], 1)).toBeNull();
  });

  it("counts the takes that aren't playing", () => {
    const clip = addMidiClipTake(midiClip({ notes: [note("a", 1), note("b", 3)] }), [note("c", 1)]);
    const { left, right } = splitMidiClipAtBeat(clip, 2)!;
    expect(joinMidiClips([left, right], 2)).not.toBeNull();
    expect(joinMidiClips([left, right], 1)).toBeNull();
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

  it("puts the pieces of a loop back together when its fade out covers all of them", () => {
    const clip = audioClip({ startBeat: 0, durationBeats: 4, loopLengthBeats: 2, fadeOutBeats: 3 });
    const { left, right, trailing } = splitAudioClipAtBeat(clip, 0.25)!;
    expect(rejoinAudioClips([left, right, trailing!])).toMatchObject({ durationBeats: 4, fadeOutBeats: 3 });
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

describe("keepsCrossfades", () => {
  const at = (id: string, startBeat: number, changes: Partial<AudioClip> = {}) =>
    audioClip({ id, startBeat, durationBeats: 4, assetPath: `assets/${id}.wav`, ...changes });
  const joined = at("joined", 0, { durationBeats: 12 });
  const [first, last] = [at("first", 0), at("last", 8)];

  it("allows clips on their own, and a crossfade at the end of the last one", () => {
    expect(keepsCrossfades([first, last], [first, last], joined)).toBe(true);
    const next = at("next", 11);
    expect(keepsCrossfades([first, last, next], [first, last], joined)).toBe(true);
  });

  it("notices a crossfade that would end up inside the joined clip", () => {
    const between = at("between", 3);
    expect(keepsCrossfades([first, between, last], [first, last], joined)).toBe(false);
  });

  it("notices a crossfade that a fade set by hand had replaced", () => {
    const faded = { ...last, fadeOutBeats: 1 };
    expect(keepsCrossfades([first, faded, at("next", 11)], [first, faded], joined)).toBe(false);
  });
});
