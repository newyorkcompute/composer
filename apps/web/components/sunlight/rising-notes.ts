import { ditherLimit, randomNumbers, smoothStep } from "./dither";

const SECONDS_BETWEEN_NOTES = 1.5;
const SPARKS_PER_SECOND = 5;
/** In pixels, for notes of different lengths. */
const NOTE_WIDTHS = [26, 14, 14, 36, 14, 22];
/** The order in which notes leave the laptop, from left to right. */
const NOTE_PLACES = [1, 6, 3, 0, 5, 2, 7, 4];
const COLOR_COUNT = 4;

/** Places are in dots from the laptop, where they start. */
interface Note {
  x: number;
  y: number;
  width: number;
  height: number;
  color: number;
  age: number;
  sway: number;
}

interface Spark {
  x: number;
  y: number;
  speedX: number;
  speedY: number;
  color: number;
  age: number;
  seconds: number;
}

interface NotesOptions {
  dotsPerPixel: number;
  scale: number;
  /** How long each note is in sight. */
  seconds: number;
}

export interface Notes extends NotesOptions {
  clock: number;
  random: () => number;
  notes: Note[];
  sparks: Spark[];
}

/** The first picture already has notes in the air. */
export function startNotes(options: NotesOptions): Notes {
  const state: Notes = {
    ...options,
    clock: 0,
    random: randomNumbers(7),
    notes: [],
    sparks: [],
  };
  for (let step = 0; step < 300; step++) moveNotes(state, 0.1);
  return state;
}

export function moveNotes(state: Notes, seconds: number) {
  const { dotsPerPixel, random } = state;
  const unit = state.scale * dotsPerPixel;
  const noteScale = Math.max(0.6, state.scale) * dotsPerPixel;
  const before = Math.floor(state.clock / SECONDS_BETWEEN_NOTES);
  state.clock += seconds;
  const count = Math.floor(state.clock / SECONDS_BETWEEN_NOTES);
  if (count !== before) {
    state.notes.push({
      x: (NOTE_PLACES[count % NOTE_PLACES.length]! * 8.6 - 40) * unit,
      y: 0,
      width: Math.round(NOTE_WIDTHS[count % NOTE_WIDTHS.length]! * noteScale),
      height: Math.max(3, Math.round(7 * noteScale)),
      color: (count * 3 + (count >> 2)) % COLOR_COUNT,
      age: 0,
      sway: count * 2.1,
    });
  }
  if (random() < seconds * SPARKS_PER_SECOND) {
    state.sparks.push({
      x: (random() * 80 - 40) * unit,
      y: 0,
      speedX: (random() - 0.5) * 9,
      speedY: 12 + random() * 14,
      color: Math.floor(random() * COLOR_COUNT),
      age: 0,
      seconds: state.seconds * (0.3 + random() * 0.6),
    });
  }
  for (const note of state.notes) {
    note.age += seconds;
    note.y -= seconds * (14.5 + ((note.sway * 7) % 6)) * unit;
    note.x += seconds * (Math.sin(note.age * 0.35 + note.sway) * 4 - 1.5) * unit;
  }
  for (const spark of state.sparks) {
    spark.age += seconds;
    spark.y -= seconds * spark.speedY * unit;
    spark.x += seconds * spark.speedX * unit;
  }
  state.notes = state.notes.filter((note) => note.age < state.seconds);
  state.sparks = state.sparks.filter((spark) => spark.age < spark.seconds);
}

export function drawNotes(
  context: CanvasRenderingContext2D,
  state: Notes,
  colors: string[],
  laptop: { x: number; y: number },
  dotSize: number,
) {
  const dot = (x: number, y: number) =>
    context.fillRect((laptop.x + x) * dotSize, (laptop.y + y) * dotSize, dotSize, dotSize);
  for (const spark of state.sparks) {
    context.fillStyle = colors[spark.color]!;
    context.globalAlpha = spark.age < spark.seconds * 0.6 ? 0.9 : 0.5;
    dot(Math.floor(spark.x), Math.floor(spark.y));
  }
  context.globalAlpha = 1;
  // A note loses its dots as it rises.
  for (const note of state.notes) {
    const left = 1 - smoothStep(state.seconds * 0.4, state.seconds, note.age);
    const noteX = Math.floor(note.x);
    const noteY = Math.floor(note.y);
    context.fillStyle = colors[note.color]!;
    for (let y = 0; y < note.height; y++) {
      for (let x = 0; x < note.width; x++) {
        if (left > ditherLimit(x, y)) dot(noteX + x, noteY - y);
      }
    }
  }
}
