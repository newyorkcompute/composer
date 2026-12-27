/** The song in the demo: eight bars, counted in eighth notes from its start. */
export const BARS = 8;
const STEPS_PER_BAR = 8;
export const SONG_STEPS = BARS * STEPS_PER_BAR;

export type Note = { start: number; length: number; pitch: number };
export type TrackId = "guitar" | "bass" | "drums" | "chords";
export type EditId = "bass" | "break" | "lift";
export type Clip = { fromBar: number; toBar: number; notes: Note[]; madeBy?: EditId };
export type Song = Record<TrackId, Clip[]>;

/** On the drum track, these stand in for pitches. */
export const DRUM = { kick: 0, snare: 1, hat: 2 };

type Edit = {
  id: EditId;
  request: string;
  reply: string;
  /** The bars it changes, counted from 0, up to but not including `toBar`. */
  fromBar: number;
  toBar: number;
};

export const EDITS: Edit[] = [
  {
    id: "bass",
    request: "Write a bass line for my guitar",
    reply: "The new bass line follows your guitar. Your recording is unchanged.",
    fromBar: 0,
    toBar: 8,
  },
  {
    id: "break",
    request: "Give bars 5 to 8 a drum break",
    reply: "Bars 5 to 8 have a new break. Bars 1 to 4 are exactly as they were.",
    fromBar: 4,
    toBar: 8,
  },
  {
    id: "lift",
    request: "Lift the chords at the end",
    reply: "The chords in bars 7 and 8 now play an octave higher, in short hits.",
    fromBar: 6,
    toBar: 8,
  },
];

/** Am, F, C and G, twice. */
const CHORDS = [0, 1].flatMap(() => [
  [57, 60, 64],
  [53, 57, 60],
  [48, 52, 55],
  [55, 59, 62],
]);

/** Repeats a pattern of `[start, length, pitch]` in every bar from `fromBar` up to `toBar`. */
function inBars(
  fromBar: number,
  toBar: number,
  pattern: (chord: number[]) => [start: number, length: number, pitch: number][],
): Clip {
  const notes = CHORDS.slice(fromBar, toBar).flatMap((chord, index) =>
    pattern(chord).map(([start, length, pitch]) => ({
      start: (fromBar + index) * STEPS_PER_BAR + start,
      length,
      pitch,
    })),
  );
  return { fromBar, toBar, notes };
}

const picking = ([root, third, fifth]: number[]) =>
  [root, third, fifth, third, root, fifth, third, fifth].map(
    (pitch, step): [number, number, number] => [step, 1, pitch + 12],
  );

const heldChord = (chord: number[]) =>
  chord.map((pitch): [number, number, number] => [0, 7.5, pitch]);

const chordHits = (chord: number[]) =>
  [0, 3, 6].flatMap((step) =>
    chord.map((pitch): [number, number, number] => [step, 1.6, pitch + 12]),
  );

const bassLine = ([root]: number[]): [number, number, number][] => [
  [0, 2.5, root - 24],
  [3, 1, root - 24],
  [4, 1.5, root - 24],
  [6, 1, root - 17],
  [7, 0.8, root - 12],
];

const hits = (steps: number[], length: number, drum: number) =>
  steps.map((step): [number, number, number] => [step, length, drum]);

const beat = () => [
  ...hits([0, 1, 2, 3, 4, 5, 6, 7], 0.5, DRUM.hat),
  ...hits([0, 4], 0.7, DRUM.kick),
  ...hits([2, 6], 0.7, DRUM.snare),
];

const drumBreak = () => [
  ...hits([0, 2, 4, 6], 0.4, DRUM.hat),
  ...hits([0, 1.5, 5], 0.6, DRUM.kick),
  ...hits([2, 3.5, 4.5, 6, 7, 7.5], 0.4, DRUM.snare),
];

/** The song after some requests. Each one replaces only its own bars. */
export function songWith(edits: EditId[]): Song {
  return {
    guitar: [inBars(0, 8, picking)],
    bass: edits.includes("bass") ? [{ ...inBars(0, 8, bassLine), madeBy: "bass" }] : [],
    drums: edits.includes("break")
      ? [inBars(0, 4, beat), { ...inBars(4, 8, drumBreak), madeBy: "break" }]
      : [inBars(0, 8, beat)],
    chords: edits.includes("lift")
      ? [inBars(0, 6, heldChord), { ...inBars(6, 8, chordHits), madeBy: "lift" }]
      : [inBars(0, 8, heldChord)],
  };
}
