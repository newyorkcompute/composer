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

/** Keys written with flats, for scales with a major and with a minor third. */
const FLAT_KEYS: Record<"major" | "minor", readonly string[]> = {
  major: ["C#", "D#", "F", "G#", "A#"],
  minor: ["C", "D", "D#", "F", "G", "A#"],
};

/**
 * The name musicians use for a note or chord in a key, such as Bb for A# in F major. Composer
 * itself names every black key as a sharp, but music models learned from musicians.
 */
export function spellInKey(
  name: string,
  key: { root: string; third: "major" | "minor" } | undefined,
): string {
  if (!key || !FLAT_KEYS[key.third].includes(key.root)) return name;
  return name.replace(/^[A-G]#/, (sharp) => {
    const index = NOTE_NAMES.findIndex((note) => note === sharp);
    return `${NOTE_NAMES[(index + 1) % NOTE_NAMES.length]}b`;
  });
}
