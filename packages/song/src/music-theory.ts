/** Canonical pitch-class and scale names for project key/scale settings. */

export const NOTE_NAMES = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
] as const;

export type NoteName = (typeof NOTE_NAMES)[number];

/** Names a pitch class after a pitch change. Unknown names are returned as they are. */
export function transposeNoteName<Name extends string>(
  name: Name,
  semitones: number,
): Name | NoteName {
  const index = NOTE_NAMES.findIndex((note) => note === name);
  if (index < 0) return name;
  const { length } = NOTE_NAMES;
  return NOTE_NAMES[(((index + semitones) % length) + length) % length]!;
}

export const SCALE_NAMES = [
  "major",
  "naturalMinor",
  "dorian",
  "mixolydian",
  "phrygian",
  "lydian",
  "locrian",
  "harmonicMinor",
  "melodicMinor",
] as const;

export type ScaleName = (typeof SCALE_NAMES)[number];
