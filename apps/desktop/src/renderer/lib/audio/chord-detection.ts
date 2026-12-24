import type { ChordSpan } from "@composer/desktop/shared/audio-analysis-schema";
import { NOTE_NAMES } from "@composer/song/music-theory";
import model from "@/assets/chord-weights/weights.json";
import {
  computeMagnitudeSpectrum,
  forEachSpectralPeak,
  processFramesWithYield,
  type FrameLoopOptions,
} from "./audio-spectrum";

/**
 * Names the chords in audio. Each window of about 0.28 s is described by how strong
 * the twelve notes are in it and around it, and weights learned from recordings with
 * known chords turn that into a score per chord. `assets/chord-weights` says how they
 * were made, how accurate they are, and that the constants here must match them.
 */

const FRAME_SIZE = 8192;
const HOP_SECONDS = 2048 / 22_050;
const FRAMES_PER_WINDOW = 3;
const WINDOW_SECONDS = HOP_SECONDS * FRAMES_PER_WINDOW;

const MIN_HZ = 40;
const MAX_HZ = 4500;
/** Tuning is read from the range where most notes are played. */
const MIN_TUNING_MIDI = 45;
const MAX_TUNING_MIDI = 84;
const LOWEST_MIDI = 24;
const MIDI_COUNT = 85;
/** Where bass, middle and treble meet. */
const BASS_SPLIT_MIDI = 50;
const TREBLE_SPLIT_MIDI = 74;
const SPLIT_WIDTH = 2;
/** Windows on each side that show whether one chord lasts. */
const SURROUNDING_WINDOWS = 6;

/** What a change of chord has to gain, so one odd window doesn't make a new chord. */
const CHANGE_PENALTY = 1.5;
/** A chord below this is as likely wrong as right. */
const MIN_CONFIDENCE = 0.5;
/** Drums and single notes give a stray chord here and there, but rarely this many. */
const MIN_CHORD_SHARE = 0.5;
/** Windows this far below the loudest one count as silence. */
const SILENCE_RATIO = 0.01;

const QUALITIES = ["major", "minor"] as const;
/** Chords come first, by quality and then root. The last class is "no chord". */
const NO_CHORD = QUALITIES.length * NOTE_NAMES.length;

/**
 * The chords of the audio in order, with gaps where none is clear, or null when
 * most of it has none, as in drums or a single melody. A chord's confidence is
 * about how often chords with that value are right.
 */
export async function detectChords(
  mono: Float32Array,
  sampleRate: number,
  options?: FrameLoopOptions,
): Promise<ChordSpan[] | null> {
  const windows = await measureNotes(mono, sampleRate, options);
  const loudest = Math.max(0, ...windows.map(({ level }) => level));
  if (loudest === 0) return null;

  const logChances = scoreWindows(windows.map(({ notes }) => notes));
  const path = smoothPath(logChances);
  const isChord = path.map(() => false);
  const chords: ChordSpan[] = [];
  for (let start = 0, end = 0; start < path.length; start = end) {
    const chord = path[start]!;
    while (end < path.length && path[end] === chord) end += 1;
    const confidence = mean(
      logChances.slice(start, end).map((chances) => Math.exp(chances[chord]!)),
    );
    if (chord === NO_CHORD || confidence < MIN_CONFIDENCE) continue;
    isChord.fill(true, start, end);
    chords.push({
      root: NOTE_NAMES[chord % NOTE_NAMES.length]!,
      quality: QUALITIES[Math.floor(chord / NOTE_NAMES.length)]!,
      ...windowSeconds(start, end, mono.length / sampleRate),
      confidence,
    });
  }

  if (chords.length === 0) return null;

  const sounding = isChord.filter(
    (_, index) => windows[index]!.level > loudest * SILENCE_RATIO,
  );
  const chordShare = sounding.filter(Boolean).length / sounding.length;
  return chordShare < MIN_CHORD_SHARE ? null : chords;
}

/** Frames are centered on their hop, so a window starts half a hop before its first one. */
function windowSeconds(start: number, end: number, duration: number) {
  const secondsAt = (window: number) =>
    Math.min(duration, Math.max(0, window * WINDOW_SECONDS - HOP_SECONDS / 2));
  return { startSeconds: secondsAt(start), endSeconds: secondsAt(end) };
}

interface NoteWindow {
  /** Strength of each semitone from `LOWEST_MIDI` up, with loud ones held back. */
  notes: Float64Array;
  level: number;
}

interface Peak {
  frame: number;
  midi: number;
  magnitude: number;
}

async function measureNotes(
  mono: Float32Array,
  sampleRate: number,
  options?: FrameLoopOptions,
): Promise<NoteWindow[]> {
  const hop = HOP_SECONDS * sampleRate;
  const windowCount = Math.ceil(mono.length / hop / FRAMES_PER_WINDOW);
  const range = { hzPerBin: sampleRate / FRAME_SIZE, minHz: MIN_HZ, maxHz: MAX_HZ };
  const peaks: Peak[] = [];
  await processFramesWithYield(windowCount * FRAMES_PER_WINDOW, options, (frame) => {
    const samples = samplesAround(mono, Math.round(frame * hop));
    forEachSpectralPeak(computeMagnitudeSpectrum(samples), range, (frequency, magnitude) => {
      peaks.push({ frame, midi: 69 + 12 * Math.log2(frequency / 440), magnitude });
    });
  });

  const tuning = estimateTuning(peaks);
  const frames = Array.from(
    { length: windowCount * FRAMES_PER_WINDOW },
    () => new Float64Array(MIDI_COUNT),
  );
  for (const { frame, midi, magnitude } of peaks) {
    const nearest = Math.round(midi - tuning);
    const note = nearest - LOWEST_MIDI;
    if (note < 0 || note >= MIDI_COUNT) continue;
    // Peaks count less the further they sit from a note.
    frames[frame]![note]! += magnitude * Math.cos(Math.PI * (midi - tuning - nearest)) ** 2;
  }
  return Array.from({ length: windowCount }, (_, window) => {
    const inWindow = frames.slice(window * FRAMES_PER_WINDOW, (window + 1) * FRAMES_PER_WINDOW);
    return {
      notes: new Float64Array(MIDI_COUNT).map((__, note) =>
        mean(inWindow.map((strengths) => Math.sqrt(strengths[note]!))),
      ),
      level: mean(inWindow.map((strengths) => strengths.reduce((sum, value) => sum + value, 0))),
    };
  });
}

/** One frame with its middle at `center`, silent where it reaches past the audio. */
function samplesAround(mono: Float32Array, center: number): Float32Array {
  const start = center - FRAME_SIZE / 2;
  const samples = new Float32Array(FRAME_SIZE);
  samples.set(
    mono.subarray(Math.max(0, start), Math.max(0, start + FRAME_SIZE)),
    Math.max(0, -start),
  );
  return samples;
}

/** How far the audio is tuned from A440, in semitones. */
function estimateTuning(peaks: Peak[]): number {
  let x = 0;
  let y = 0;
  for (const { midi, magnitude } of peaks) {
    if (midi <= MIN_TUNING_MIDI || midi >= MAX_TUNING_MIDI) continue;
    x += magnitude * Math.cos(2 * Math.PI * midi);
    y += magnitude * Math.sin(2 * Math.PI * midi);
  }
  return Math.atan2(y, x) / (2 * Math.PI);
}

const REGISTER_SHARES = Array.from({ length: MIDI_COUNT }, (_, note) => {
  const above = (split: number) =>
    1 / (1 + Math.exp((split - note - LOWEST_MIDI) / SPLIT_WIDTH));
  const aboveBass = above(BASS_SPLIT_MIDI);
  const treble = above(TREBLE_SPLIT_MIDI);
  return [1 - aboveBass, aboveBass * (1 - treble), treble];
});

/** The log of how likely each chord, and no chord, is in each window. */
function scoreWindows(windows: Float64Array[]): number[][] {
  const registers = windows.map((notes) =>
    [0, 1, 2].map((register) => {
      const chroma = Array.from({ length: 12 }, () => 0);
      notes.forEach((strength, note) => {
        chroma[(note + LOWEST_MIDI) % 12]! += strength * REGISTER_SHARES[note]![register]!;
      });
      return chroma;
    }),
  );
  const totals = registers.map((chromas) => addChromas(chromas));
  const wholes = totals.map(normalize);
  const wholeAt = (index: number) =>
    wholes[Math.min(wholes.length - 1, Math.max(0, index))]!;

  return registers.map((chromas, index) => {
    const parts = chromas.map(normalize);
    const chordFeatures = [
      ...parts,
      ...[0, -1, 1, -2, 2].map((offset) => wholeAt(index + offset)),
    ];
    const surroundings = normalize(
      addChromas(
        totals.slice(Math.max(0, index - SURROUNDING_WINDOWS), index + SURROUNDING_WINDOWS + 1),
      ),
    );
    const levels = chromas.map(sum);
    const level = sum(levels);
    // How few notes stand out, and in which register, tells drums and single notes apart.
    const noChordFeatures = [
      1,
      ...strongestFirst(wholes[index]!).slice(0, 6),
      ...levels.map((value) => (level > 0 ? value / level : 0)),
      ...strongestFirst(surroundings).slice(0, 8),
      ...strongestFirst(parts[1]!).slice(0, 6),
    ];
    return logSoftmax([
      ...QUALITIES.flatMap((quality) =>
        NOTE_NAMES.map((_, root) => chordScore(model.chords[quality], chordFeatures, root)),
      ),
      dot(noChordFeatures, model.noChord),
    ]);
  });
}

/** Weights are stored from the root up, so one set serves all twelve roots. */
function chordScore(
  { notes, bias }: { notes: number[][]; bias: number },
  features: number[][],
  root: number,
): number {
  let score = bias;
  features.forEach((chroma, row) => {
    for (let step = 0; step < 12; step += 1) {
      score += chroma[(root + step) % 12]! * notes[row]![step]!;
    }
  });
  return score;
}

/** The likeliest class for each window when every change costs `CHANGE_PENALTY`. */
function smoothPath(logChances: number[][]): number[] {
  if (logChances.length === 0) return [];
  let scores = logChances[0]!;
  const cameFrom = logChances.slice(1).map((chances) => {
    const best = indexOfMax(scores);
    const afterChange = scores[best]! - CHANGE_PENALTY;
    const previous = scores.map((score, index) => (score >= afterChange ? index : best));
    scores = chances.map((chance, index) => chance + Math.max(scores[index]!, afterChange));
    return previous;
  });
  const path = [indexOfMax(scores)];
  for (const previous of cameFrom.toReversed()) path.push(previous[path.at(-1)!]!);
  return path.toReversed();
}

function addChromas(chromas: number[][]): number[] {
  return Array.from({ length: 12 }, (_, note) => sum(chromas.map((chroma) => chroma[note]!)));
}

function normalize(values: number[]): number[] {
  const length = Math.hypot(...values);
  return values.map((value) => (length > 0 ? value / length : 0));
}

function strongestFirst(values: number[]): number[] {
  return values.toSorted((a, b) => b - a);
}

function logSoftmax(scores: number[]): number[] {
  const max = Math.max(...scores);
  const total = Math.log(sum(scores.map((score) => Math.exp(score - max))));
  return scores.map((score) => score - max - total);
}

function indexOfMax(values: number[]): number {
  return values.indexOf(Math.max(...values));
}

function dot(a: number[], b: number[]): number {
  return a.reduce((total, value, index) => total + value * b[index]!, 0);
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function mean(values: number[]): number {
  return values.length > 0 ? sum(values) / values.length : 0;
}
