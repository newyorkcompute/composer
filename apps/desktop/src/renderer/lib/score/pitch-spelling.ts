import type { NoteName, ScaleName } from "@composer/desktop/shared/music-theory";

export type PitchSpelling = {
  step: "C" | "D" | "E" | "F" | "G" | "A" | "B";
  alter: number;
  octave: number;
};

export const KEY_TO_FIFTHS: Record<NoteName, number> = {
  C: 0,
  "C#": 7,
  D: 2,
  "D#": 9,
  E: 4,
  F: -1,
  "F#": 6,
  G: 1,
  "G#": 8,
  A: 3,
  "A#": 10,
  B: 5,
};

const NOTE_NAME_TO_PC: Record<NoteName, number> = {
  C: 0,
  "C#": 1,
  D: 2,
  "D#": 3,
  E: 4,
  F: 5,
  "F#": 6,
  G: 7,
  "G#": 8,
  A: 9,
  "A#": 10,
  B: 11,
};

const PC_TO_MAJOR_NOTE: Record<number, NoteName> = {
  0: "C",
  1: "C#",
  2: "D",
  3: "D#",
  4: "E",
  5: "F",
  6: "F#",
  7: "G",
  8: "G#",
  9: "A",
  10: "A#",
  11: "B",
};

const SHARP_SPELLINGS: PitchSpelling[] = [
  { step: "C", alter: 0, octave: 0 },
  { step: "C", alter: 1, octave: 0 },
  { step: "D", alter: 0, octave: 0 },
  { step: "D", alter: 1, octave: 0 },
  { step: "E", alter: 0, octave: 0 },
  { step: "F", alter: 0, octave: 0 },
  { step: "F", alter: 1, octave: 0 },
  { step: "G", alter: 0, octave: 0 },
  { step: "G", alter: 1, octave: 0 },
  { step: "A", alter: 0, octave: 0 },
  { step: "A", alter: 1, octave: 0 },
  { step: "B", alter: 0, octave: 0 },
];

const FLAT_SPELLINGS: PitchSpelling[] = [
  { step: "C", alter: 0, octave: 0 },
  { step: "D", alter: -1, octave: 0 },
  { step: "D", alter: 0, octave: 0 },
  { step: "E", alter: -1, octave: 0 },
  { step: "E", alter: 0, octave: 0 },
  { step: "F", alter: 0, octave: 0 },
  { step: "G", alter: -1, octave: 0 },
  { step: "G", alter: 0, octave: 0 },
  { step: "A", alter: -1, octave: 0 },
  { step: "A", alter: 0, octave: 0 },
  { step: "B", alter: -1, octave: 0 },
  { step: "B", alter: 0, octave: 0 },
];

function prefersSharps(fifths: number): boolean {
  return fifths >= 0;
}

export function keySignatureFifths(key: NoteName, scale: ScaleName): number {
  if (scale === "major") {
    return KEY_TO_FIFTHS[key];
  }
  if (scale === "naturalMinor") {
    const pc = NOTE_NAME_TO_PC[key];
    const relMajorPc = (pc + 3) % 12;
    const relMajor = PC_TO_MAJOR_NOTE[relMajorPc];
    return KEY_TO_FIFTHS[relMajor];
  }
  return KEY_TO_FIFTHS[key];
}

export function midiPitchToSpelling(
  pitch: number,
  key: NoteName,
  scale: ScaleName,
): PitchSpelling {
  const pc = ((pitch % 12) + 12) % 12;
  const octave = Math.floor(pitch / 12) - 1;
  const fifths = keySignatureFifths(key, scale);
  const table = prefersSharps(fifths) ? SHARP_SPELLINGS : FLAT_SPELLINGS;
  const base = table[pc];
  return { step: base.step, alter: base.alter, octave };
}