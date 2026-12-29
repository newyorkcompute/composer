import { createNoteId } from "./helpers";
import { MAX_NOTES_PER_CLIP, MIN_NOTE_BEATS } from "./project-file";
import type { Beat, MidiNote } from "./types";

export const ARPEGGIO_DIRECTIONS = ["up", "down", "upDown", "random"] as const;
export type ArpeggioDirection = (typeof ARPEGGIO_DIRECTIONS)[number];

/** How long each note of an arpeggio lasts, in beats. */
const ARPEGGIO_STEP_BEATS = {
  "1/8": 1 / 2,
  "1/8T": 1 / 3,
  "1/16": 1 / 4,
  "1/16T": 1 / 6,
  "1/32": 1 / 8,
} as const satisfies Record<string, Beat>;
export type ArpeggioSpeed = keyof typeof ARPEGGIO_STEP_BEATS;
export const ARPEGGIO_SPEEDS = Object.keys(ARPEGGIO_STEP_BEATS) as [
  ArpeggioSpeed,
  ...ArpeggioSpeed[],
];

export const MAX_ARPEGGIO_OCTAVES = 3;

export type Arpeggio = {
  type: "arpeggiate";
  direction: ArpeggioDirection;
  speed: ArpeggioSpeed;
  /** How many octaves it climbs, starting with the chord's own. */
  octaves: number;
};

export const STRUM_DIRECTIONS = ["up", "down"] as const;

export type Strum = {
  type: "strum";
  /** Up plays the lowest note first. */
  direction: (typeof STRUM_DIRECTIONS)[number];
  /** 0 plays the notes together, 1 puts them `MAX_STRUM_GAP_BEATS` apart. */
  amount: number;
};

/** A change to how the notes of each chord follow one another. */
export type ChordEdit = Arpeggio | Strum;

const MAX_STRUM_GAP_BEATS = 0.1;
/**
 * Notes this close to the one before still belong to its chord. The widest strum has to. Chords
 * played by hand end that unevenly too, so an arpeggio adds no note for a remainder that short.
 */
const MAX_CHORD_GAP_BEATS = MAX_STRUM_GAP_BEATS + 1e-6;
/** A strummed note keeps at least this much of its length. */
const MIN_STRUMMED_SHARE = 0.5;
const MAX_PITCH = 127;

/**
 * Applies the edit to all of these notes. An arpeggio that no clip can hold ends right after
 * `MAX_NOTES_PER_CLIP` notes, so check the count.
 */
export function editChords(notes: readonly MidiNote[], edit: ChordEdit): MidiNote[] {
  return edit.type === "strum" ? strum(notes, edit) : arpeggiate(notes, edit);
}

const endOf = (note: MidiNote): Beat => note.startBeat + note.durationBeats;

/** The notes that start together, in the order they play. A strummed chord counts as together. */
function notesByStart(notes: readonly MidiNote[]): MidiNote[][] {
  const groups: MidiNote[][] = [];
  for (const note of [...notes].sort((a, b) => a.startBeat - b.startBeat)) {
    const group = groups.at(-1);
    const previous = group?.at(-1);
    if (group && previous && note.startBeat - previous.startBeat <= MAX_CHORD_GAP_BEATS) {
      group.push(note);
    } else {
      groups.push([note]);
    }
  }
  return groups;
}

function strum(notes: readonly MidiNote[], { direction, amount }: Strum): MidiNote[] {
  const strummed = new Map<string, MidiNote>();
  for (const chord of notesByStart(notes)) {
    if (chord.length === 1) continue;
    const [{ startBeat }] = chord;
    const upwards = chord.toSorted((a, b) => a.pitch - b.pitch);
    const inOrder = direction === "up" ? upwards : upwards.toReversed();
    // One gap for all, or a short note would play before its turn.
    const gap = inOrder.reduce((widest, note, index) => {
      const length = endOf(note) - startBeat;
      const room = length - Math.max(length * MIN_STRUMMED_SHARE, MIN_NOTE_BEATS);
      return index === 0 ? widest : Math.min(widest, Math.max(0, room) / index);
    }, amount * MAX_STRUM_GAP_BEATS);
    inOrder.forEach((note, index) => {
      const start = startBeat + index * gap;
      strummed.set(note.id, {
        ...note,
        startBeat: start,
        durationBeats: Math.max(MIN_NOTE_BEATS, endOf(note) - start),
      });
    });
  }
  return notes.map((note) => strummed.get(note.id) ?? note);
}

/**
 * Plays the notes that sound together one after another for as long as they last. It starts over
 * wherever new notes come in, so a held bass note joins every chord above it.
 */
function arpeggiate(
  notes: readonly MidiNote[],
  { direction, speed, octaves }: Arpeggio,
): MidiNote[] {
  const stepBeats = ARPEGGIO_STEP_BEATS[speed];
  const chords = notesByStart(notes);
  const arpeggio: MidiNote[] = [];
  let held: MidiNote[] = [];

  chords.forEach((chord, index) => {
    const [{ startBeat }] = chord;
    const nextStart = chords[index + 1]?.[0].startBeat ?? Infinity;
    const isSounding = (beat: Beat) => (note: MidiNote) =>
      endOf(note) - beat > MAX_CHORD_GAP_BEATS;
    held = [...held.filter(isSounding(startBeat)), ...chord];

    let order: MidiNote[] = [];
    for (let step = 0; arpeggio.length <= MAX_NOTES_PER_CLIP; step += 1) {
      const beat = startBeat + step * stepBeats;
      if (nextStart - beat <= MAX_CHORD_GAP_BEATS) break;
      const sounding = step === 0 ? held : held.filter(isSounding(beat));
      if (sounding.length === 0) break;
      const isNewChord = step === 0 || sounding.length < held.length;
      held = sounding;
      if (isNewChord || (direction === "random" && step % order.length === 0)) {
        order = playingOrder(held, direction, octaves);
      }
      const { pitch, velocity } = order[step % order.length];
      const lastBeat = Math.min(nextStart, Math.max(...held.map(endOf)));
      arpeggio.push({
        id: createNoteId(),
        pitch,
        velocity,
        startBeat: beat,
        durationBeats: Math.max(MIN_NOTE_BEATS, Math.min(stepBeats, lastBeat - beat)),
      });
    }
  });
  return arpeggio;
}

/** One round of the arpeggio. */
function playingOrder(
  chord: readonly MidiNote[],
  direction: ArpeggioDirection,
  octaves: number,
): MidiNote[] {
  // Pitches repeat where a chord spans an octave. Each plays once, as in the lowest octave.
  const byPitch = new Map<number, MidiNote>();
  for (let octave = 0; octave < octaves; octave += 1) {
    for (const note of chord) {
      const pitch = note.pitch + octave * 12;
      if (pitch <= MAX_PITCH && !byPitch.has(pitch)) byPitch.set(pitch, { ...note, pitch });
    }
  }
  const upwards = [...byPitch.values()].sort((a, b) => a.pitch - b.pitch);
  switch (direction) {
    case "up":
      return upwards;
    case "down":
      return upwards.reverse();
    case "upDown":
      // The top and bottom notes play once each time around.
      return [...upwards, ...upwards.slice(1, -1).reverse()];
    case "random":
      return shuffled(upwards);
  }
}

function shuffled<T>(items: readonly T[]): T[] {
  return items
    .map((item) => ({ item, place: Math.random() }))
    .sort((a, b) => a.place - b.place)
    .map(({ item }) => item);
}
