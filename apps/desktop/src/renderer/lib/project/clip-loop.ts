import type { Beat, MidiClip, MidiNote } from "./types";

export const MIN_LOOP_LENGTH_BEATS = 0.25;
const EPSILON = 1e-6;

export interface NormalizedMidiClipLoop {
  loopOffsetBeats: Beat;
  loopLengthBeats: Beat;
  sourceStartBeat: Beat;
  sourceEndBeat: Beat;
  clipEndBeat: Beat;
}

export function normalizeMidiClipLoop(clip: MidiClip): NormalizedMidiClipLoop {
  const duration = Math.max(MIN_LOOP_LENGTH_BEATS, clip.durationBeats);
  const loopOffsetBeats = clampBeat(
    clip.loopOffsetBeats ?? 0,
    0,
    Math.max(0, duration - MIN_LOOP_LENGTH_BEATS),
  );
  const maxLength = Math.max(MIN_LOOP_LENGTH_BEATS, duration - loopOffsetBeats);
  const loopLengthBeats = clampBeat(
    clip.loopLengthBeats ?? maxLength,
    MIN_LOOP_LENGTH_BEATS,
    maxLength,
  );

  const sourceStartBeat = clip.startBeat + loopOffsetBeats;
  return {
    loopOffsetBeats,
    loopLengthBeats,
    sourceStartBeat,
    sourceEndBeat: sourceStartBeat + loopLengthBeats,
    clipEndBeat: clip.startBeat + duration,
  };
}

export function isMidiClipLooping(clip: MidiClip): boolean {
  const loop = normalizeMidiClipLoop(clip);
  return loop.sourceEndBeat < loop.clipEndBeat - EPSILON;
}

export function expandedMidiClipNotes(clip: MidiClip): MidiNote[] {
  const loop = normalizeMidiClipLoop(clip);
  if (!isMidiClipLooping(clip)) return [...clip.notes];

  const sourceNotes = clip.notes.filter((note) =>
    note.startBeat < loop.sourceEndBeat &&
    note.startBeat + note.durationBeats > loop.sourceStartBeat,
  );
  const notes: MidiNote[] = [];
  const iterations = Math.ceil(
    (loop.clipEndBeat - loop.sourceStartBeat) / loop.loopLengthBeats,
  );

  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const offset = iteration * loop.loopLengthBeats;
    for (const note of sourceNotes) {
      const startBeat = note.startBeat + offset;
      const endBeat = startBeat + note.durationBeats;
      if (startBeat >= loop.clipEndBeat || endBeat <= clip.startBeat) continue;
      notes.push({
        ...note,
        id: iteration === 0 ? note.id : `${note.id}-loop-${iteration}`,
        startBeat,
        durationBeats: Math.min(note.durationBeats, loop.clipEndBeat - startBeat),
      });
    }
  }

  return notes.filter((note) => note.durationBeats > EPSILON);
}

/**
 * Notes whose onset falls in the half-open range [rangeStartBeat, rangeEndBeat).
 * For looping clips, only materializes loop iterations that can produce onsets in range.
 */
export function expandedMidiClipNotesInRange(
  clip: MidiClip,
  rangeStartBeat: Beat,
  rangeEndBeat: Beat,
): MidiNote[] {
  if (rangeEndBeat <= rangeStartBeat) return [];

  if (!isMidiClipLooping(clip)) {
    return clip.notes.filter(
      (note) =>
        note.startBeat >= rangeStartBeat - EPSILON &&
        note.startBeat < rangeEndBeat - EPSILON,
    );
  }

  const loop = normalizeMidiClipLoop(clip);
  const sourceNotes = clip.notes.filter(
    (note) =>
      note.startBeat < loop.sourceEndBeat &&
      note.startBeat + note.durationBeats > loop.sourceStartBeat,
  );
  const notes: MidiNote[] = [];
  const iterations = Math.ceil(
    (loop.clipEndBeat - loop.sourceStartBeat) / loop.loopLengthBeats,
  );
  const loopLength = loop.loopLengthBeats;

  for (const note of sourceNotes) {
    const iterationMin = Math.max(
      0,
      Math.ceil((rangeStartBeat - note.startBeat) / loopLength - EPSILON),
    );
    const iterationMax = Math.min(
      iterations - 1,
      Math.floor((rangeEndBeat - note.startBeat - EPSILON) / loopLength),
    );
    if (iterationMin > iterationMax) continue;

    for (let iteration = iterationMin; iteration <= iterationMax; iteration += 1) {
      const offset = iteration * loopLength;
      const startBeat = note.startBeat + offset;
      const endBeat = startBeat + note.durationBeats;
      if (startBeat >= loop.clipEndBeat || endBeat <= clip.startBeat) continue;
      notes.push({
        ...note,
        id: iteration === 0 ? note.id : `${note.id}-loop-${iteration}`,
        startBeat,
        durationBeats: Math.min(note.durationBeats, loop.clipEndBeat - startBeat),
      });
    }
  }

  return notes.filter((note) => note.durationBeats > EPSILON);
}

export function sourceDurationForMidiClip(clip: MidiClip): Beat {
  return normalizeMidiClipLoop(clip).loopLengthBeats;
}

function clampBeat(value: Beat, min: Beat, max: Beat): Beat {
  return Math.min(max, Math.max(min, value));
}
