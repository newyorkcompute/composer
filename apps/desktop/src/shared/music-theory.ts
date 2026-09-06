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
