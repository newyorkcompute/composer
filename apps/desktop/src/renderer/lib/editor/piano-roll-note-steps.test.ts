import { describe, expect, it } from "vitest";
import type { MidiNote } from "@composer/song";
import { buildDuplicatedNotes, nudgeSelectedNotes } from "./piano-roll-note-steps";

const bounds = { clipStartBeat: 4, clipEndBeat: 12 };

function note(id: string, startBeat: number, durationBeats = 0.5, pitch = 60): MidiNote {
  return { id, startBeat, durationBeats, pitch, velocity: 90 };
}

describe("nudgeSelectedNotes", () => {
  const nudge = (
    notes: MidiNote[],
    steps: { gridSteps?: number; semitones?: number },
    snapBeats: number | null = 0.25,
  ) =>
    nudgeSelectedNotes(
      notes,
      notes.map(({ id }) => id),
      { gridSteps: 0, semitones: 0, ...steps },
      snapBeats,
      bounds,
    );

  it("moves by one step of the grid, and by a sixteenth with the grid off", () => {
    expect(nudge([note("a", 5)], { gridSteps: 1 }, 1)[0]!.startBeat).toBe(6);
    expect(nudge([note("a", 5)], { gridSteps: -1 }, null)[0]!.startBeat).toBe(4.75);
  });

  it("keeps the timing of notes that are off the grid", () => {
    const moved = nudge([note("a", 5.1), note("b", 5.6)], { gridSteps: 1 });
    expect(moved.map(({ startBeat }) => startBeat)).toEqual([5.35, 5.85]);
  });

  it("does not move a group when one note would leave the clip", () => {
    const notes = [note("a", 4), note("b", 11.5)];
    expect(nudge(notes, { gridSteps: -1 })).toEqual(notes);
    expect(nudge(notes, { gridSteps: 1 })).toEqual(notes);
  });

  it("does not turn an octave into a smaller step at the top and bottom", () => {
    const high = [note("a", 5, 1, 120)];
    const low = [note("a", 5, 1, 5)];
    expect(nudge(high, { semitones: 12 })).toEqual(high);
    expect(nudge(low, { semitones: -12 })).toEqual(low);
    expect(nudge(high, { semitones: -12 })[0]!.pitch).toBe(108);
  });

  it("walks triplets back to the exact start of the clip", () => {
    let notes = [note("a", 5)];
    for (let step = 0; step < 3; step += 1) notes = nudge(notes, { gridSteps: -1 }, 1 / 3);
    expect(notes[0]!.startBeat).toBeCloseTo(4);
    expect(notes[0]!.startBeat).toBeGreaterThanOrEqual(4);
  });

  it("lets a note that already hangs over the end move back in or change pitch", () => {
    const over = [note("a", 11.75, 1)];
    expect(nudge(over, { gridSteps: -1 })[0]!.startBeat).toBe(11.5);
    expect(nudge(over, { semitones: 1 })[0]).toMatchObject({ startBeat: 11.75, pitch: 61 });
  });
});

describe("buildDuplicatedNotes", () => {
  const startsOf = (notes: MidiNote[], snapBeats: number | null = 0.25) =>
    buildDuplicatedNotes(
      notes,
      notes.map(({ id }) => id),
      snapBeats,
      bounds,
    ).map(({ startBeat }) => startBeat);

  it("repeats a short note on the next grid step", () => {
    expect(startsOf([note("a", 4, 0.2)])).toEqual([4.25]);
    expect(startsOf([note("a", 4, 1 / 3)], 1 / 3)[0]).toBeCloseTo(4 + 1 / 3);
  });

  it("keeps a bar of drums in time although its last hit is short", () => {
    const bar = [4, 5, 6, 7].map((beat) => note(`n${beat}`, beat, 0.25));
    expect(startsOf(bar)).toEqual([8, 9, 10, 11]);
  });

  it("follows a grid coarser than a beat, and the notes alone with the grid off", () => {
    const pair = [note("a", 4, 0.25), note("b", 5, 0.25)];
    expect(startsOf(pair, 4)).toEqual([8, 9]);
    expect(startsOf(pair, null)).toEqual([5.25, 6.25]);
  });

  it("stops at the end of the clip", () => {
    const notes = [note("a", 7, 1), note("b", 9, 2), note("c", 11, 1)];
    expect(buildDuplicatedNotes(notes, ["a", "b", "c"], 0.25, bounds)).toEqual([]);
    expect(buildDuplicatedNotes(notes, ["a", "b"], 0.25, bounds)).toEqual([
      { startBeat: 11, durationBeats: 1, pitch: 60, velocity: 90 },
    ]);
    expect(buildDuplicatedNotes([note("a", 8, 2.5)], ["a"], 0.25, bounds)).toEqual([
      { startBeat: 11, durationBeats: 1, pitch: 60, velocity: 90 },
    ]);
  });
});
