import type { NoteName, ScaleName } from "@/lib/project";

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

const NOTE_TO_SEMITONE: Record<NoteName, number> = {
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

export function noteNameToMidi(key: NoteName, octave = 4): number {
  return (octave + 1) * 12 + NOTE_TO_SEMITONE[key];
}

export function scaleDegreeToMidi(
  key: NoteName,
  scale: ScaleName,
  degree: number,
  octave = 4,
): number {
  const intervals = SCALE_INTERVALS[scale];
  const wrapped = ((degree % intervals.length) + intervals.length) % intervals.length;
  const octaves = Math.floor(degree / intervals.length);
  const root = noteNameToMidi(key, octave);
  return root + intervals[wrapped] + octaves * 12;
}

export function isPitchInScale(pitch: number, key: NoteName, scale: ScaleName): boolean {
  const root = NOTE_TO_SEMITONE[key];
  const pc = ((pitch % 12) + 12) % 12;
  const intervals = SCALE_INTERVALS[scale];
  return intervals.some((i) => (root + i) % 12 === pc);
}

export function nearestScalePitch(
  pitch: number,
  key: NoteName,
  scale: ScaleName,
): number {
  if (isPitchInScale(pitch, key, scale)) return pitch;
  for (let delta = 1; delta <= 6; delta++) {
    if (isPitchInScale(pitch + delta, key, scale)) return pitch + delta;
    if (isPitchInScale(pitch - delta, key, scale)) return pitch - delta;
  }
  return pitch;
}

/** Diatonic triad roots for a bar (I-VI-IV-V style in minor). */
export function chordDegreesForBars(
  barCount: number,
  scale: ScaleName,
  seed: number,
): number[] {
  const isMinor =
    scale === "naturalMinor" ||
    scale === "dorian" ||
    scale === "phrygian" ||
    scale === "harmonicMinor" ||
    scale === "melodicMinor";
  const progression = isMinor ? [0, 5, 3, 4, 0, 5, 6, 4] : [0, 4, 5, 3, 0, 5, 3, 4];
  const degrees: number[] = [];
  for (let i = 0; i < barCount; i++) {
    const idx = (i + seed) % progression.length;
    degrees.push(progression[idx]);
  }
  return degrees;
}

export function triadPitches(
  key: NoteName,
  scale: ScaleName,
  degree: number,
  octave = 4,
): [number, number, number] {
  return [
    scaleDegreeToMidi(key, scale, degree, octave),
    scaleDegreeToMidi(key, scale, degree + 2, octave),
    scaleDegreeToMidi(key, scale, degree + 4, octave),
  ];
}
