import type { MidiNote } from "@composer/song";
import { PIANO_HIGH_PITCH, PIANO_LOW_PITCH, PIANO_SNAP_BEATS } from "./piano-roll";
import {
  applyMoveEdit,
  getNoteAggregateBounds,
  getSelectedNotes,
  noteEndBeat,
  type ClipBounds,
} from "./piano-roll-note-edit";

/** Absorbs rounding, so a third of a beat taken three times still counts as one beat. */
const BEAT_TOLERANCE = 1e-6;

/** The whole step if there is room for it, otherwise none of it. */
function stepWithin(step: number, lowest: number, highest: number): number {
  if (step < 0 && step >= lowest - BEAT_TOLERANCE) return Math.max(step, lowest);
  if (step > 0 && step <= highest + BEAT_TOLERANCE) return Math.min(step, highest);
  return 0;
}

/**
 * Move the selected notes together by grid steps and semitones. A step that would
 * take any of them out of the clip or the pitch range is not taken, so notes keep
 * their place on the grid and an octave stays an octave.
 */
export function nudgeSelectedNotes(
  notes: readonly MidiNote[],
  selectedIds: readonly string[],
  steps: { gridSteps: number; semitones: number },
  snapBeats: number | null,
  bounds: ClipBounds,
): MidiNote[] {
  const group = getNoteAggregateBounds(getSelectedNotes(notes, selectedIds));
  if (!group) return [...notes];
  return applyMoveEdit(notes, selectedIds, {
    beatDelta: stepWithin(
      steps.gridSteps * (snapBeats ?? PIANO_SNAP_BEATS),
      bounds.clipStartBeat - group.minStartBeat,
      bounds.clipEndBeat - group.maxEndBeat,
    ),
    pitchDelta: stepWithin(
      steps.semitones,
      PIANO_LOW_PITCH - group.minPitch,
      PIANO_HIGH_PITCH - group.maxPitch,
    ),
  });
}

/**
 * How far after the original a duplicate starts. The last note rarely fills its
 * beat, so a group longer than a beat repeats on a whole beat and stays in time.
 */
function duplicateOffset(spanBeats: number, snapBeats: number | null): number {
  if (snapBeats === null) return spanBeats;
  const unit = spanBeats > 1 + BEAT_TOLERANCE ? Math.max(1, snapBeats) : snapBeats;
  return Math.ceil(spanBeats / unit - BEAT_TOLERANCE) * unit;
}

/**
 * Copies of the selected notes, placed right after them. Copies stop at the end
 * of the clip: a note that crosses it is shortened and later ones are left out.
 */
export function buildDuplicatedNotes(
  notes: readonly MidiNote[],
  selectedIds: readonly string[],
  snapBeats: number | null,
  bounds: ClipBounds,
): Omit<MidiNote, "id">[] {
  const selected = getSelectedNotes(notes, selectedIds);
  const group = getNoteAggregateBounds(selected);
  if (!group) return [];
  const offset = duplicateOffset(group.maxEndBeat - group.minStartBeat, snapBeats);
  return selected.flatMap(({ id: _id, ...note }) => {
    const startBeat = note.startBeat + offset;
    if (startBeat >= bounds.clipEndBeat - BEAT_TOLERANCE) return [];
    const endBeat = Math.min(noteEndBeat(note) + offset, bounds.clipEndBeat);
    return [{ ...note, startBeat, durationBeats: endBeat - startBeat }];
  });
}
