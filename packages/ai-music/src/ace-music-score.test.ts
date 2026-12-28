import { describe, expect, it } from "vitest";

import { isAceMusicChord, writeAceMusicScore, type AceMusicScoreInput } from "./ace-music-score";

const note = (pitch: number, startBeat: number, durationBeats: number) => ({
  pitch,
  startBeat,
  durationBeats,
});

const write = (input: Partial<AceMusicScoreInput>) =>
  writeAceMusicScore({
    tempo: 120,
    timeSignature: { beatsPerBar: 4, beatUnit: 4 },
    key: "C",
    scale: "major",
    barCount: 1,
    chords: [],
    melody: [],
    isSung: true,
    sections: [],
    ...input,
  });

/** The bars of one voice. */
const voice = (score: string, name: "Vocal" | "Ins") =>
  score
    .slice(score.indexOf("K:"))
    .split("\n")
    .flatMap((line, index, lines) =>
      lines[index - 1] === `V: ${name}` ? line.replace(/ \|$/, "").split(" | ") : [],
    );

/** How many steps a bar lasts. */
const lengthOf = (bar: string) =>
  [...bar.replace(/"[^"]*"/g, "").matchAll(/[A-Ga-gz][,']*(\d*)/g)].reduce(
    (sum, [, length]) => sum + Number(length || 1),
    0,
  );

describe("a score for ACE Music", () => {
  it("has the header, sections and both voices in the documented order", () => {
    const score = write({
      barCount: 5,
      chords: ["Am", "F G"],
      melody: [note(69, 0, 1), note(72, 1, 3)],
      key: "A",
      scale: "naturalMinor",
      sections: [{ bar: 4, name: "Chorus" }],
    });
    expect(score).toBe(`X:1
T:
M:4/4
L:1/16
Q:1/4=120
V: Vocal
V: Ins
K:Am
% verse
V: Vocal
"Am"A4c12 | "F"z8"G"z8 | "Am"z16 | "F"z8"G"z8 |
V: Ins
z16 | z16 | z16 | z16 |
% chorus
V: Vocal
"Am"z16 |
V: Ins
z16 |
`);
  });

  it("gives an instrumental melody to the instrument, and keeps the chords with the voice", () => {
    const score = write({ chords: ["C"], melody: [note(60, 0, 4)], isSung: false });
    expect(voice(score, "Vocal")).toEqual(['"C"z16']);
    expect(voice(score, "Ins")).toEqual(["C16"]);
  });

  it("ties a note over a bar line, a chord change and a length that needs two notes", () => {
    const score = write({ barCount: 2, chords: ["C F"], melody: [note(67, 0.75, 4.5)] });
    expect(voice(score, "Vocal")).toEqual(['"C"z3G4-G-"F"G8-', '"C"G4-Gz3"F"z8']);
  });

  it("keeps the highest of notes that sound together", () => {
    const score = write({ melody: [note(76, 1, 1), note(60, 0, 4)] });
    expect(voice(score, "Vocal")).toEqual(["C4e4C8"]);
  });

  it.each([
    ["C", "major", [60, 61, 60, 73], "C4^C4=C4^c4"],
    ["F", "major", [70, 71, 70, 46], "B4=B4_B4_B,,4"],
    ["F#", "major", [65, 66, 64, 65], "E4F4=E4^E4"],
    ["D#", "naturalMinor", [63, 65, 84, 48], "D4E4=c'4=C,4"],
    ["C", "harmonicMinor", [63, 71, 70, 72], "E4=B4_B4c4"],
  ] as const)("spells notes for %s %s", (key, scale, pitches, bar) => {
    const melody = pitches.map((pitch, beat) => note(pitch, beat, 1));
    expect(voice(write({ key, scale, melody }), "Vocal")).toEqual([bar]);
  });

  it.each([
    [2, 4],
    [3, 4],
    [5, 4],
    [6, 8],
    [7, 8],
    [12, 8],
  ])("fills every bar of %i/%i exactly, also with loose timing", (beatsPerBar, beatUnit) => {
    const melody = Array.from({ length: 40 }, (_, i) => note(55 + (i % 20), i * 0.37, 0.61));
    const score = write({
      timeSignature: { beatsPerBar, beatUnit },
      barCount: 6,
      chords: ["C", "Dm G7 Em"],
      melody,
    });
    // Sixteenths in a bar of quarter notes, thirty-seconds in one of eighths.
    const perBar = beatsPerBar * 4;
    for (const name of ["Vocal", "Ins"] as const) {
      expect(voice(score, name).map(lengthOf)).toEqual(new Array(6).fill(perBar));
    }
  });

  it("knows which chords ACE Music can read", () => {
    expect(["Am", "Bbmaj7", "F#m7b5", "-"].every(isAceMusicChord)).toBe(true);
    expect(["H", "Cadd9", "am", '"C'].some(isAceMusicChord)).toBe(false);
  });
});
