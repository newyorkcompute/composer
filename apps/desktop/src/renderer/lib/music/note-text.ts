import type { Beat, MidiNote } from "@composer/song";

/** A note before it has an id. */
export type WrittenNote = Omit<MidiNote, "id">;

export type NoteTextResult =
  | { ok: true; notes: WrittenNote[] }
  | { ok: false; error: string };

const MAX_NOTES = 4096;
const MAX_REPORTED_PROBLEMS = 5;
const DEFAULT_VELOCITY = 90;

const EVENT =
  /^(.+?)\s*@\s*(\d+(?:\.\d+)?|\.\d+)\s*:\s*(\d+(?:\.\d+)?|\.\d+)(?:\s*v\s*(\d+))?$/i;
const NOTE_NAME = /^([A-G])(#{1,2}|b{1,2})?(-?\d)$/i;
const SEMITONES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** MIDI pitch of a note name such as "Eb3" (C4 is 60) or of a plain number. */
function parsePitch(text: string): number | null {
  let pitch: number;
  const name = NOTE_NAME.exec(text);
  if (name) {
    const [, letter, accidental = "", octave] = name;
    const shift = accidental.startsWith("#") ? accidental.length : -accidental.length;
    pitch = (Number(octave) + 1) * 12 + SEMITONES[letter.toUpperCase()] + shift;
  } else if (/^\d{1,3}$/.test(text)) {
    pitch = Number(text);
  } else {
    return null;
  }
  return pitch >= 0 && pitch <= 127 ? pitch : null;
}

/**
 * Reads notes the assistant wrote as text, such as "C3 Eb3 G3@0:4 v80, Bb3@2:1": pitches,
 * start beat, length in beats, velocity. It is several times shorter than JSON, so parts
 * arrive sooner and cost less. The notation is based on Google Creative Lab's GemJam
 * skills: https://github.com/googlecreativelab/agent-skills
 *
 * `patternBeats` is how much was written. It repeats until it fills `lengthBeats`.
 */
export function parseNoteText(
  text: string,
  { patternBeats, lengthBeats }: { patternBeats: Beat; lengthBeats: Beat },
): NoteTextResult {
  const pattern: WrittenNote[] = [];
  const problems: string[] = [];

  for (const event of text.split(/[,;\n]/).map((part) => part.trim())) {
    if (!event) continue;
    const match = EVENT.exec(event);
    if (!match) {
      problems.push(`"${event}" is not in the form C3 Eb3 G3@0:4 v80.`);
      continue;
    }
    const startBeat = Number(match[2]);
    const durationBeats = Number(match[3]);
    const velocity = match[4] ? Number(match[4]) : DEFAULT_VELOCITY;
    if (startBeat >= patternBeats) {
      problems.push(
        `"${event}" starts at beat ${startBeat}, but there are only ${patternBeats} beats. Count from the start of the part, not of the song.`,
      );
    }
    if (durationBeats <= 0) problems.push(`"${event}" has no length.`);
    if (velocity < 1 || velocity > 127) {
      problems.push(`"${event}" needs a velocity from 1 to 127.`);
    }
    for (const name of match[1].split(/[\s+]+/)) {
      const pitch = parsePitch(name);
      if (pitch === null) problems.push(`"${name}" in "${event}" is not a MIDI note.`);
      else pattern.push({ pitch, startBeat, durationBeats, velocity });
    }
  }

  if (problems.length > 0) {
    const more = problems.length - MAX_REPORTED_PROBLEMS;
    return {
      ok: false,
      error: [
        ...problems.slice(0, MAX_REPORTED_PROBLEMS),
        ...(more > 0 ? [`And ${more} more.`] : []),
      ].join(" "),
    };
  }
  if (pattern.length === 0) return { ok: false, error: "There are no notes." };
  if (pattern.length * Math.ceil(lengthBeats / patternBeats) > MAX_NOTES) {
    return { ok: false, error: `A part can have at most ${MAX_NOTES} notes.` };
  }
  return { ok: true, notes: endBeforeNextHit(repeat(pattern, patternBeats, lengthBeats), lengthBeats) };
}

function repeat(
  pattern: readonly WrittenNote[],
  patternBeats: Beat,
  lengthBeats: Beat,
): WrittenNote[] {
  const notes: WrittenNote[] = [];
  for (let offset = 0; offset < lengthBeats; offset += patternBeats) {
    for (const note of pattern) {
      const startBeat = note.startBeat + offset;
      if (startBeat < lengthBeats) notes.push({ ...note, startBeat });
    }
  }
  return notes.sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
}

/**
 * Ends each note by the end of the part, and by the next note of the same pitch, which
 * would otherwise be cut short when the first one is released.
 */
function endBeforeNextHit(notes: readonly WrittenNote[], lengthBeats: Beat): WrittenNote[] {
  const nextStart = new Map<number, Beat>();
  const result: WrittenNote[] = [];
  for (const note of notes.toReversed()) {
    const limit = nextStart.get(note.pitch) ?? lengthBeats;
    // Written twice at the same beat.
    if (limit <= note.startBeat) continue;
    nextStart.set(note.pitch, note.startBeat);
    result.push({
      ...note,
      durationBeats: Math.min(note.durationBeats, limit - note.startBeat),
    });
  }
  return result.reverse();
}
