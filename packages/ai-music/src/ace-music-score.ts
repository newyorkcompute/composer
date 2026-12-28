import { NOTE_NAMES, type NoteName, type ScaleName } from "@composer/song/music-theory";
import { barBeats, timeSignatureLabel, type TimeSignature } from "@composer/song/time-signature";

export interface AceMusicScoreInput {
  tempo: number;
  timeSignature: TimeSignature;
  key: NoteName;
  scale: ScaleName;
  barCount: number;
  /**
   * The chords of each bar, such as "Am" or "Am F". Those of one bar share it
   * equally, and "-" means none. A shorter list repeats until the end.
   */
  chords: readonly string[];
  /** One line of notes, counted in quarter notes from the first bar. Of notes that overlap, the highest is kept. */
  melody: readonly { pitch: number; startBeat: number; durationBeats: number }[];
  /** True when a voice sings the melody, false when an instrument plays it. */
  isSung: boolean;
  /** In order, with the bar that each one starts at. */
  sections: readonly { bar: number; name: string }[];
}

/** The lengths that one note can have in the score. Others are tied together from these. */
const NOTE_LENGTHS = [16, 12, 8, 6, 4, 3, 2, 1];
const BARS_PER_LINE = 4;
const NO_CHORD = "-";
const CHORD = /^[A-G][#b]?(?:m7b5|m\(maj7\)|maj7|dim7|7sus4|sus2|sus4|dim|aug|m7|m6|m|7|6)?$/;

export const isAceMusicChord = (name: string) => name === NO_CHORD || CHORD.test(name);

export const chordsOfBar = (bar: string) => bar.trim().split(/\s+/);

/** ACE Music knows 24 keys. The modes are written as the major or minor key with the same root. */
const MAJOR_LIKE: readonly ScaleName[] = ["major", "lydian", "mixolydian"];
const MAJOR_KEYS = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const MINOR_KEYS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "Bb", "B"];
/** Sharps in the key signature of each major key, from C up. Flats are negative. */
const SHARPS = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5];
const SHARP_ORDER = "FCGDAEB";
const LETTERS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const ACCIDENTALS: Record<number, string> = { [-1]: "_", 0: "=", 1: "^" };

function keySignature(key: NoteName, scale: ScaleName) {
  const root = NOTE_NAMES.indexOf(key);
  const isMajor = MAJOR_LIKE.includes(scale);
  const sharps = SHARPS[isMajor ? root : (root + 3) % 12]!;
  const altered = sharps > 0 ? SHARP_ORDER.slice(0, sharps) : SHARP_ORDER.slice(7 + sharps);
  return {
    name: isMajor ? MAJOR_KEYS[root]! : `${MINOR_KEYS[root]!}m`,
    step: sharps < 0 ? -1 : 1,
    shiftOf: (letter: string) => (sharps !== 0 && altered.includes(letter) ? Math.sign(sharps) : 0),
  };
}

type KeySignature = ReturnType<typeof keySignature>;

/** Names a pitch, with an accidental where the key or an earlier note of the bar asks for one. */
function writePitch(pitch: number, key: KeySignature, alteredInBar: Set<string>): string {
  const pitchClass = pitch % 12;
  const letterFor = (shift: (letter: string) => number) =>
    Object.keys(LETTERS).find((letter) => LETTERS[letter]! + shift(letter) === pitchClass);
  const inKey = letterFor(key.shiftOf);
  const letter = inKey ?? letterFor(() => 0) ?? letterFor(() => key.step)!;
  const shift = pitchClass - LETTERS[letter]!;
  const needsAccidental = !inKey || alteredInBar.has(letter);
  if (!inKey) alteredInBar.add(letter);

  const octave = Math.floor(pitch / 12) - 5;
  const name = octave >= 1 ? letter.toLowerCase() : letter;
  const marks = octave >= 1 ? "'".repeat(octave - 1) : ",".repeat(-octave);
  return `${needsAccidental ? ACCIDENTALS[shift] : ""}${name}${marks}`;
}

const writeLength = (length: number) => (length === 1 ? "" : String(length));

function splitLength(length: number): number[] {
  const parts: number[] = [];
  for (let left = length; left > 0; left -= parts.at(-1)!) {
    parts.push(NOTE_LENGTHS.find((part) => part <= left)!);
  }
  return parts;
}

type Melody = AceMusicScoreInput["melody"];

/** For each step of the score, the note that sounds then. */
function soundingNotes(melody: Melody, stepsPerBeat: number, stepCount: number) {
  const steps = new Array<Melody[number] | undefined>(stepCount).fill(undefined);
  for (const note of [...melody].sort((a, b) => a.pitch - b.pitch)) {
    const start = Math.round(note.startBeat * stepsPerBeat);
    const end = Math.max(start + 1, Math.round((note.startBeat + note.durationBeats) * stepsPerBeat));
    steps.fill(note, Math.min(stepCount, Math.max(0, start)), Math.min(stepCount, Math.max(0, end)));
  }
  return steps;
}

/** The chords of a bar by the step they start at. */
function chordSteps(bar: string | undefined, stepsPerBar: number): Map<number, string> {
  if (bar === undefined) return new Map();
  const names = chordsOfBar(bar);
  return new Map(
    names.map((name, index) => [Math.round((index * stepsPerBar) / names.length), name] as const),
  );
}

/**
 * Writes the song's chords and melody as the kind of ABC notation that ACE Music reads.
 *
 * @see https://acemusic.ai/api-docs/score-format/
 */
export function writeAceMusicScore(input: AceMusicScoreInput): string {
  const { timeSignature, barCount, chords, isSung } = input;
  const stepsPerBeat = timeSignature.beatUnit <= 4 ? 4 : 8;
  const stepsPerBar = barBeats(timeSignature) * stepsPerBeat;
  const key = keySignature(input.key, input.scale);
  const sounding = soundingNotes(input.melody, stepsPerBeat, barCount * stepsPerBar);
  const silent = new Array<undefined>(sounding.length).fill(undefined);

  const writeBar = (notes: readonly (Melody[number] | undefined)[], bar: number, hasChords: boolean) => {
    const changes = hasChords
      ? chordSteps(chords[bar % chords.length], stepsPerBar)
      : new Map<number, string>();
    const alteredInBar = new Set<string>();
    const first = bar * stepsPerBar;
    let text = "";
    for (let step = 0; step < stepsPerBar; ) {
      const note = notes[first + step];
      let end = step + 1;
      while (end < stepsPerBar && notes[first + end] === note && !changes.has(end)) end += 1;
      const chord = changes.get(step);
      if (chord && chord !== NO_CHORD) text += `"${chord}"`;
      const isHeld = note !== undefined && notes[first + end] === note;
      const parts = splitLength(end - step);
      text += parts
        .map((length, index) => {
          if (!note) return `z${writeLength(length)}`;
          const tie = index < parts.length - 1 || isHeld ? "-" : "";
          return `${writePitch(note.pitch, key, alteredInBar)}${writeLength(length)}${tie}`;
        })
        .join("");
      step = end;
    }
    return text;
  };

  const lines = [
    "X:1",
    "T:",
    `M:${timeSignatureLabel(timeSignature)}`,
    `L:1/${stepsPerBeat * 4}`,
    `Q:1/4=${Math.round(input.tempo)}`,
    "V: Vocal",
    "V: Ins",
    `K:${key.name}`,
  ];
  const sectionAt = new Map(
    input.sections.map(({ bar, name }) => [bar, name.replace(/\s+/g, " ").trim().toLowerCase()]),
  );
  if (!sectionAt.has(0)) sectionAt.set(0, "verse");
  for (let bar = 0; bar < barCount; ) {
    const section = sectionAt.get(bar);
    if (section) lines.push(`% ${section}`);
    let end = bar + 1;
    while (end < barCount && end < bar + BARS_PER_LINE && !sectionAt.has(end)) end += 1;
    const bars = Array.from({ length: end - bar }, (_, index) => bar + index);
    const vocal = isSung ? sounding : silent;
    const instrument = isSung ? silent : sounding;
    lines.push("V: Vocal", `${bars.map((at) => writeBar(vocal, at, chords.length > 0)).join(" | ")} |`);
    lines.push("V: Ins", `${bars.map((at) => writeBar(instrument, at, false)).join(" | ")} |`);
    bar = end;
  }
  return `${lines.join("\n")}\n`;
}
