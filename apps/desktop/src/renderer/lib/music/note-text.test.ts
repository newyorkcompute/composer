import { describe, expect, it } from "vitest";

import { parseNoteText, type WrittenNote } from "./note-text";

function notes(text: string, patternBeats = 16, lengthBeats = patternBeats): WrittenNote[] {
  const result = parseNoteText(text, { patternBeats, lengthBeats });
  if (!result.ok) throw new Error(result.error);
  return result.notes;
}

function error(text: string, patternBeats = 16): string {
  const result = parseNoteText(text, { patternBeats, lengthBeats: patternBeats });
  if (result.ok) throw new Error("Expected an error.");
  return result.error;
}

describe("parseNoteText", () => {
  it("reads chords, single notes, velocities and note numbers", () => {
    expect(notes("C3 Eb3 G3@0:3.5 v80, Bb3@4:.5\n36@6:0.25 v110;")).toEqual([
      { pitch: 48, startBeat: 0, durationBeats: 3.5, velocity: 80 },
      { pitch: 51, startBeat: 0, durationBeats: 3.5, velocity: 80 },
      { pitch: 55, startBeat: 0, durationBeats: 3.5, velocity: 80 },
      { pitch: 58, startBeat: 4, durationBeats: 0.5, velocity: 90 },
      { pitch: 36, startBeat: 6, durationBeats: 0.25, velocity: 110 },
    ]);
  });

  it.each([
    ["C4", 60],
    ["F#2", 42],
    ["bb2", 46],
    ["B#3", 60],
    ["Cb4", 59],
    ["Ebb4", 62],
    ["C-1", 0],
    ["G9", 127],
  ])("reads %s as MIDI note %i", (name, pitch) => {
    expect(notes(`${name}@0:1`)[0].pitch).toBe(pitch);
  });

  it("repeats a short pattern and stops at the end of the part", () => {
    expect(notes("C2@0:1, D2@3:1", 4, 10).map((note) => [note.pitch, note.startBeat])).toEqual([
      [36, 0],
      [38, 3],
      [36, 4],
      [38, 7],
      [36, 8],
    ]);
  });

  it("ends notes at the next note of the same pitch and at the end of the part", () => {
    expect(
      notes("C3@0:4, C3@2:1, E3@3:9, C3@0:4", 4).map((note) => [
        note.pitch,
        note.startBeat,
        note.durationBeats,
      ]),
    ).toEqual([
      [48, 0, 2],
      [48, 2, 1],
      [52, 3, 1],
    ]);
  });

  it.each([
    ["H3@0:1", /"H3".*not a MIDI note/],
    ["G#9@0:1", /not a MIDI note/],
    ["200@0:1", /not a MIDI note/],
    ["C3 at 0", /not in the form/],
    ["C3@16:1", /starts at beat 16, but there are only 16 beats/],
    ["C3@0:0", /has no length/],
    ["C3@0:1 v0", /velocity from 1 to 127/],
    [" , ", /no notes/],
  ])("explains what is wrong with %s", (text, message) => {
    expect(error(text)).toMatch(message);
  });

  it("reports only the first few problems", () => {
    expect(error(Array.from({ length: 9 }, () => "X@0:1").join(", "))).toMatch(/And 4 more\.$/);
  });

  it("refuses a pattern that would repeat into far too many notes", () => {
    const text = Array.from({ length: 100 }, (_, i) => `C3@${i / 100}:0.01`).join(",");
    expect(parseNoteText(text, { patternBeats: 1, lengthBeats: 512 })).toEqual({
      ok: false,
      error: "A part can have at most 4096 notes.",
    });
  });
});
