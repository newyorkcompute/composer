/** The song that the welcome film builds: eight bars of A minor, F, C and G, drawn as clips. */

const BARS = 8;
/** Notes are placed in eighths of a bar. */
const STEPS_PER_BAR = 8;
/** Clips are drawn on a canvas this high, and as wide as their steps. */
const CLIP_HEIGHT = 100;

/** Start and length in steps, and a pitch. A drum's pitch is its row. */
type Note = [start: number, length: number, pitch: number];
type Chord = [root: number, third: number, fifth: number];
type NoteRange = { low: number; high: number; thickness: number };

const CHORDS: Chord[] = [
  [57, 60, 64],
  [53, 57, 60],
  [48, 52, 55],
  [55, 59, 62],
];

const KICK = 0;
const SNARE = 1;
const HAT = 2;

const hits = (starts: number[], length: number, row: number): Note[] =>
  starts.map((start) => [start, length, row]);

const bassLine = ([root]: Chord): Note[] => [
  [0, 2.5, root - 24],
  [3, 1, root - 24],
  [4, 1.5, root - 24],
  [6, 1, root - 17],
  [7, 0.8, root - 12],
];
const heldChord = (chord: Chord): Note[] => chord.map((pitch) => [0, 7.5, pitch]);
const beat = (): Note[] => [
  ...hits([0, 1, 2, 3, 4, 5, 6, 7], 0.5, HAT),
  ...hits([0, 4], 0.7, KICK),
  ...hits([2, 6], 0.7, SNARE),
];
const drumBreak = (): Note[] => [
  ...hits([0, 2, 4, 6], 0.4, HAT),
  ...hits([0, 1.5, 5], 0.6, KICK),
  ...hits([2, 3.5, 4.5, 6, 7, 7.5], 0.4, SNARE),
];

const BASS_NOTES: NoteRange = { low: 21, high: 46, thickness: 11 };
const CHORD_NOTES: NoteRange = { low: 46, high: 76, thickness: 7 };
const DRUM_ROWS: NoteRange = { low: KICK, high: HAT, thickness: 16 };

interface FilmClip {
  name: string;
  /** Counted from 0. */
  fromBar: number;
  toBar: number;
  viewBox: string;
  path: string;
}

function clip(name: string, fromBar: number, toBar: number, path: string): FilmClip {
  const width = (toBar - fromBar) * STEPS_PER_BAR;
  return { name, fromBar, toBar, viewBox: `0 0 ${width} ${CLIP_HEIGHT}`, path };
}

function noteClip(
  name: string,
  [fromBar, toBar]: [number, number],
  pattern: (chord: Chord) => Note[],
  { low, high, thickness }: NoteRange,
): FilmClip {
  const path = Array.from({ length: toBar - fromBar }, (_, bar) =>
    pattern(CHORDS[(fromBar + bar) % CHORDS.length]!).map(([start, length, pitch]) => {
      const x = bar * STEPS_PER_BAR + start;
      const y = 80 - ((pitch - low) / (high - low)) * 72;
      return `M${x.toFixed(2)} ${y.toFixed(1)}h${length}v${thickness}h-${length}z`;
    }),
  );
  return clip(name, fromBar, toBar, path.flat().join(""));
}

/** Plucked notes that fade out, five lines to a step. */
function recordingClip(name: string): FilmClip {
  const path = Array.from({ length: BARS * STEPS_PER_BAR * 5 }, (_, index) => {
    const fade = 1 - (index % 5) / 5;
    const grain = ((index * index * 31 + index * 17) % 97) / 97;
    const height = 8 + 86 * (0.25 + 0.75 * fade ** 2) * (0.45 + 0.55 * grain);
    const y = (CLIP_HEIGHT - height) / 2;
    return `M${(index / 5).toFixed(1)} ${y.toFixed(1)}h.12v${height.toFixed(1)}h-.12z`;
  });
  return clip(name, 0, BARS, path.join(""));
}

export interface FilmTrack {
  name: string;
  color: string;
  clips: FilmClip[];
  /** What it holds once bars 5 to 8 were changed. Without it, the track stays the same. */
  changedClips?: FilmClip[];
}

export const BAR_NUMBERS = Array.from({ length: BARS }, (_, index) => index + 1);

export const RECORDING: FilmTrack = {
  name: "Guitar",
  color: "var(--track-0)",
  clips: [recordingClip("Porch take")],
};

export const GENERATED_TRACKS: FilmTrack[] = [
  {
    name: "Bass",
    color: "var(--track-2)",
    clips: [noteClip("Bass line", [0, 8], bassLine, BASS_NOTES)],
  },
  {
    name: "Drums",
    color: "var(--track-1)",
    clips: [noteClip("Beat", [0, 8], beat, DRUM_ROWS)],
    changedClips: [
      noteClip("Beat", [0, 4], beat, DRUM_ROWS),
      noteClip("New break", [4, 8], drumBreak, DRUM_ROWS),
    ],
  },
  {
    name: "Chords",
    color: "var(--track-3)",
    clips: [noteClip("Chords", [0, 8], heldChord, CHORD_NOTES)],
  },
];
