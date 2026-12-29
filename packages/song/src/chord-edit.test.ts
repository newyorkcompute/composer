import { describe, expect, it } from "vitest";
import { editChords, type Arpeggio, type Strum } from "./chord-edit";
import { MAX_NOTES_PER_CLIP, MIN_NOTE_BEATS } from "./project-file";
import type { MidiNote } from "./types";

const note = (pitch: number, startBeat: number, durationBeats: number, velocity = 90): MidiNote => ({
  id: `${pitch}@${startBeat}`,
  pitch,
  startBeat,
  durationBeats,
  velocity,
});
const chord = (pitches: number[], startBeat: number, durationBeats: number) =>
  pitches.map((pitch) => note(pitch, startBeat, durationBeats));

const arpeggiate = (notes: MidiNote[], settings: Partial<Arpeggio> = {}) =>
  editChords(notes, { type: "arpeggiate", direction: "up", speed: "1/8", octaves: 1, ...settings });
const strum = (notes: MidiNote[], settings: Partial<Strum> = {}) =>
  editChords(notes, { type: "strum", direction: "up", amount: 1, ...settings });

const pitches = (notes: MidiNote[]) => notes.map(({ pitch }) => pitch);
const starts = (notes: MidiNote[]) => notes.map(({ startBeat }) => startBeat);

const C = [60, 64, 67];

describe("arpeggiate", () => {
  it.each([
    ["up", [60, 64, 67, 60, 64, 67, 60, 64]],
    ["down", [67, 64, 60, 67, 64, 60, 67, 64]],
    ["upDown", [60, 64, 67, 64, 60, 64, 67, 64]],
  ] as const)("plays a chord %s for as long as it lasts", (direction, expected) => {
    const result = arpeggiate(chord(C, 4, 4), { direction });
    expect(pitches(result)).toEqual(expected);
    expect(starts(result)).toEqual([4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5]);
    expect(result.every(({ durationBeats }) => durationBeats === 0.5)).toBe(true);
    expect(new Set(result.map(({ id }) => id)).size).toBe(8);
  });

  it("plays every note once a round in random order", () => {
    const result = pitches(arpeggiate(chord(C, 0, 3), { direction: "random" }));
    expect(result.slice(0, 3).sort()).toEqual(C);
    expect(result.slice(3).sort()).toEqual(C);
  });

  it("climbs over octaves and leaves out notes above the highest pitch", () => {
    expect(pitches(arpeggiate(chord(C, 0, 3), { octaves: 2 }))).toEqual([60, 64, 67, 72, 76, 79]);
    expect(pitches(arpeggiate(chord([110, 120], 0, 2), { octaves: 2 }))).toEqual([110, 120, 122, 110]);
  });

  it("plays a note once where the next octave repeats it", () => {
    expect(pitches(arpeggiate(chord([57, 64, 69], 0, 2.5), { octaves: 2 }))).toEqual([
      57, 64, 69, 76, 81,
    ]);
  });

  it("starts over at each chord, with a held bass note in both", () => {
    const result = arpeggiate([note(36, 0, 4), ...chord([60, 64], 0, 2), ...chord([62, 65], 2, 2)]);
    expect(pitches(result)).toEqual([36, 60, 64, 36, 36, 62, 65, 36]);
  });

  it("goes on with the notes that are left when others end", () => {
    expect(pitches(arpeggiate([note(60, 0, 2), note(64, 0, 1)]))).toEqual([60, 64, 60, 60]);
  });

  it("keeps rests, and ends where the chord ends", () => {
    const result = arpeggiate([...chord(C, 0, 0.75), ...chord(C, 2, 0.5)]);
    expect(starts(result)).toEqual([0, 0.5, 2]);
    expect(result.map(({ durationBeats }) => durationBeats)).toEqual([0.5, 0.25, 0.5]);
  });

  it("adds no blip where a chord was held slightly too long", () => {
    expect(arpeggiate(chord(C, 0, 0.55))).toHaveLength(1);
  });

  it("stops once there are more notes than a clip can hold", () => {
    expect(arpeggiate(chord(C, 0, 1_000_000), { speed: "1/32" })).toHaveLength(
      MAX_NOTES_PER_CLIP + 1,
    );
  });

  it("fits triplets into the beat", () => {
    const result = arpeggiate([...chord(C, 0, 1), ...chord(C, 1, 1)], { speed: "1/8T" });
    expect(pitches(result)).toEqual([...C, ...C]);
    expect(result[3].startBeat).toBe(1);
  });

  it("takes a chord whose notes start slightly apart as one, with each note's velocity", () => {
    const result = arpeggiate([note(60, 0.02, 1, 80), note(64, 0, 1, 50), note(67, 0.08, 1, 70)]);
    expect(result.map(({ pitch, startBeat, velocity }) => [pitch, startBeat, velocity])).toEqual([
      [60, 0, 80],
      [64, 0.5, 50],
    ]);
  });
});

describe("strum", () => {
  it("starts the notes one after another and keeps where they end", () => {
    const result = strum(chord(C, 1, 2));
    expect(starts(result)).toEqual([1, 1.1, 1.2]);
    for (const { startBeat, durationBeats } of result) {
      expect(startBeat + durationBeats).toBeCloseTo(3);
    }
    expect(starts(strum(chord(C, 1, 2), { direction: "down" }))).toEqual([1.2, 1.1, 1]);
  });

  it("puts the notes back together at 0", () => {
    const original = chord(C, 1, 2);
    const back = strum(strum(original), { amount: 0 });
    expect(starts(back)).toEqual([1, 1, 1]);
    for (const { durationBeats } of back) expect(durationBeats).toBeCloseTo(2);
  });

  it("keeps the order and the chord together when one note is short", () => {
    const uneven = [note(60, 0, 4), note(64, 0, 4), note(68, 0, 0.02)];
    const result = strum(uneven);
    expect(starts(result)).toEqual([0, 0.005, 0.01]);
    expect(starts(strum(strum([note(60, 0, 4), note(64, 0, 0.02), note(68, 0, 4)]), { amount: 0 })))
      .toEqual([0, 0, 0]);
  });

  it("never makes a note too short to save", () => {
    const shortest = [60, 64].map((pitch) => note(pitch, 4, MIN_NOTE_BEATS));
    for (const { durationBeats } of [...strum(shortest), ...arpeggiate(shortest)]) {
      expect(durationBeats).toBeGreaterThanOrEqual(MIN_NOTE_BEATS);
    }
  });

  it("leaves a melody alone and at least half of a short note", () => {
    const melody = [note(60, 0, 1), note(62, 1, 1)];
    expect(strum(melody)).toEqual(melody);
    expect(strum(chord([60, 62, 64, 65, 67], 0, 0.25)).at(-1)).toMatchObject({
      startBeat: 0.125,
      durationBeats: 0.125,
    });
  });
});
