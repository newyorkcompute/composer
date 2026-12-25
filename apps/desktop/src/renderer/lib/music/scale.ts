import { NOTE_NAMES, type NoteName, type ScaleName } from "@composer/song/music-theory";

export const SCALE_INTERVALS: Record<ScaleName, readonly number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  naturalMinor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  locrian: [0, 1, 3, 5, 6, 8, 10],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
  melodicMinor: [0, 2, 3, 5, 7, 9, 11],
};

export function isPitchInScale(pitch: number, key: NoteName, scale: ScaleName): boolean {
  const root = NOTE_NAMES.indexOf(key);
  const pc = ((pitch % 12) + 12) % 12;
  const intervals = SCALE_INTERVALS[scale];
  return intervals.some((i) => (root + i) % 12 === pc);
}
