import { z } from "zod";

/** As written on paper: 6/8 has 6 beats in a bar, each an eighth note. */
export interface TimeSignature {
  beatsPerBar: number;
  beatUnit: number;
}

/** What the user and the assistant can choose from. MIDI files can bring others. */
export const TIME_SIGNATURE_LABELS = [
  "2/4",
  "3/4",
  "4/4",
  "5/4",
  "6/8",
  "7/8",
  "9/8",
  "12/8",
] as const;

const BEAT_UNITS = [1, 2, 4, 8, 16, 32];
const MAX_BEATS_PER_BAR = 32;

/**
 * Length of a bar in quarter notes. The project stores every position in quarter
 * notes, and its tempo counts them, whatever the time signature.
 */
export function barBeats({ beatsPerBar, beatUnit }: TimeSignature): number {
  return (beatsPerBar * 4) / beatUnit;
}

/** Length in quarter notes of the beat that the metronome clicks and the counter counts. */
export function countedBeatLength({ beatUnit }: TimeSignature): number {
  return 4 / beatUnit;
}

export function timeSignatureLabel({ beatsPerBar, beatUnit }: TimeSignature): string {
  return `${beatsPerBar}/${beatUnit}`;
}

export function parseTimeSignature(label: string): TimeSignature | null {
  const match = /^(\d+)\/(\d+)$/.exec(label);
  if (!match) return null;
  const [beatsPerBar, beatUnit] = [Number(match[1]), Number(match[2])];
  return beatsPerBar >= 1 && beatsPerBar <= MAX_BEATS_PER_BAR && BEAT_UNITS.includes(beatUnit)
    ? { beatsPerBar, beatUnit }
    : null;
}

export const timeSignatureLabelSchema = z
  .string()
  .refine((label) => parseTimeSignature(label) !== null, { message: "not a time signature" });
