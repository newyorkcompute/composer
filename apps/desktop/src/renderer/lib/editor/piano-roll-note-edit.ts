import type { MidiNote } from "@/lib/project";
import {
  PIANO_HIGH_PITCH,
  PIANO_LOW_PITCH,
  PIANO_SNAP_BEATS,
} from "./piano-roll";

export type NoteDragMode = "move" | "resize-start" | "resize-end";

export const MIN_NOTE_DURATION_BEATS = PIANO_SNAP_BEATS;
export const NOTE_EDGE_GRIP_PX = 8;
export const NOTE_DRAG_THRESHOLD_PX = 3;

export interface ClipBounds {
  clipStartBeat: number;
  clipEndBeat: number;
}

export interface MoveDelta {
  beatDelta: number;
  pitchDelta: number;
}

export interface NoteAggregateBounds {
  minStartBeat: number;
  maxEndBeat: number;
  minPitch: number;
  maxPitch: number;
}

export function snapBeat(beat: number, snap = PIANO_SNAP_BEATS): number {
  return Math.round(beat / snap) * snap;
}

export function snapBeatDelta(delta: number, snap = PIANO_SNAP_BEATS): number {
  return Math.round(delta / snap) * snap;
}

export function snapPitchDelta(delta: number): number {
  return Math.round(delta);
}

export function noteEndBeat(
  note: Pick<MidiNote, "startBeat" | "durationBeats">,
): number {
  return note.startBeat + note.durationBeats;
}

export function hitTestNoteEdge(
  offsetXPx: number,
  noteWidthPx: number,
  gripPx = NOTE_EDGE_GRIP_PX,
): NoteDragMode {
  const grip = Math.min(gripPx, noteWidthPx / 3);
  if (offsetXPx <= grip) return "resize-start";
  if (offsetXPx >= noteWidthPx - grip) return "resize-end";
  return "move";
}

export function getSelectedNotes(
  notes: readonly MidiNote[],
  selectedIds: readonly string[],
): MidiNote[] {
  const selected = new Set(selectedIds);
  return notes.filter((note) => selected.has(note.id));
}

export function getNoteAggregateBounds(
  notes: readonly MidiNote[],
): NoteAggregateBounds | null {
  if (notes.length === 0) return null;

  let minStartBeat = Infinity;
  let maxEndBeat = -Infinity;
  let minPitch = Infinity;
  let maxPitch = -Infinity;

  for (const note of notes) {
    minStartBeat = Math.min(minStartBeat, note.startBeat);
    maxEndBeat = Math.max(maxEndBeat, noteEndBeat(note));
    minPitch = Math.min(minPitch, note.pitch);
    maxPitch = Math.max(maxPitch, note.pitch);
  }

  return { minStartBeat, maxEndBeat, minPitch, maxPitch };
}

export function clampMoveDelta(
  notes: readonly MidiNote[],
  selectedIds: readonly string[],
  rawBeatDelta: number,
  rawPitchDelta: number,
  bounds: ClipBounds,
): MoveDelta {
  const selected = getSelectedNotes(notes, selectedIds);
  const aggregate = getNoteAggregateBounds(selected);
  if (!aggregate) return { beatDelta: 0, pitchDelta: 0 };

  let beatDelta = snapBeatDelta(rawBeatDelta);
  let pitchDelta = snapPitchDelta(rawPitchDelta);

  if (aggregate.minStartBeat + beatDelta < bounds.clipStartBeat) {
    beatDelta = bounds.clipStartBeat - aggregate.minStartBeat;
  }
  if (aggregate.maxEndBeat + beatDelta > bounds.clipEndBeat) {
    beatDelta = bounds.clipEndBeat - aggregate.maxEndBeat;
  }

  if (aggregate.minPitch + pitchDelta < PIANO_LOW_PITCH) {
    pitchDelta = PIANO_LOW_PITCH - aggregate.minPitch;
  }
  if (aggregate.maxPitch + pitchDelta > PIANO_HIGH_PITCH) {
    pitchDelta = PIANO_HIGH_PITCH - aggregate.maxPitch;
  }

  return { beatDelta, pitchDelta };
}

export function applyMoveEdit(
  notes: readonly MidiNote[],
  selectedIds: readonly string[],
  delta: MoveDelta,
): MidiNote[] {
  const selected = new Set(selectedIds);
  return notes.map((note) => {
    if (!selected.has(note.id)) return note;
    return {
      ...note,
      startBeat: note.startBeat + delta.beatDelta,
      pitch: note.pitch + delta.pitchDelta,
    };
  });
}

export function applyResizeStartEdit(
  note: MidiNote,
  targetStartBeat: number,
  bounds: ClipBounds,
): MidiNote {
  const originalEnd = noteEndBeat(note);
  const snappedStart = snapBeat(targetStartBeat);
  const clampedStart = Math.max(
    bounds.clipStartBeat,
    Math.min(snappedStart, originalEnd - MIN_NOTE_DURATION_BEATS),
  );
  return {
    ...note,
    startBeat: clampedStart,
    durationBeats: originalEnd - clampedStart,
  };
}

export function applyResizeEndEdit(
  note: MidiNote,
  targetEndBeat: number,
  bounds: ClipBounds,
): MidiNote {
  const start = note.startBeat;
  const snappedEnd = snapBeat(targetEndBeat);
  const clampedEnd = Math.min(
    bounds.clipEndBeat,
    Math.max(snappedEnd, start + MIN_NOTE_DURATION_BEATS),
  );
  return {
    ...note,
    durationBeats: clampedEnd - start,
  };
}

export function applyNoteDragEdit(input: {
  notes: readonly MidiNote[];
  mode: NoteDragMode;
  grabbedNoteId: string;
  selectedIds: readonly string[];
  rawBeatDelta: number;
  rawPitchDelta: number;
  bounds: ClipBounds;
}): MidiNote[] {
  const {
    notes,
    mode,
    grabbedNoteId,
    selectedIds,
    rawBeatDelta,
    rawPitchDelta,
    bounds,
  } = input;

  if (mode === "move") {
    const delta = clampMoveDelta(
      notes,
      selectedIds,
      rawBeatDelta,
      rawPitchDelta,
      bounds,
    );
    return applyMoveEdit(notes, selectedIds, delta);
  }

  const grabbed = notes.find((note) => note.id === grabbedNoteId);
  if (!grabbed) return [...notes];

  if (mode === "resize-start") {
    const updated = applyResizeStartEdit(
      grabbed,
      grabbed.startBeat + snapBeatDelta(rawBeatDelta),
      bounds,
    );
    return notes.map((note) => (note.id === grabbedNoteId ? updated : note));
  }

  const updated = applyResizeEndEdit(
    grabbed,
    noteEndBeat(grabbed) + snapBeatDelta(rawBeatDelta),
    bounds,
  );
  return notes.map((note) => (note.id === grabbedNoteId ? updated : note));
}

export function isNoOpNoteEdit(
  before: readonly MidiNote[],
  after: readonly MidiNote[],
): boolean {
  if (before.length !== after.length) return false;
  return before.every((note, index) => {
    const next = after[index];
    return (
      note.id === next.id &&
      note.startBeat === next.startBeat &&
      note.durationBeats === next.durationBeats &&
      note.pitch === next.pitch &&
      note.velocity === next.velocity
    );
  });
}

export function deleteSelectedNotes(
  notes: readonly MidiNote[],
  selectedIds: readonly string[],
): MidiNote[] {
  if (selectedIds.length === 0) return [...notes];
  const remove = new Set(selectedIds);
  return notes.filter((note) => !remove.has(note.id));
}

export function clipBoundsFromClip(clip: {
  startBeat: number;
  durationBeats: number;
}): ClipBounds {
  return {
    clipStartBeat: clip.startBeat,
    clipEndBeat: clip.startBeat + clip.durationBeats,
  };
}

export function pointerDeltaToEditDeltas(input: {
  deltaXPx: number;
  deltaYPx: number;
  pixelsPerBeat: number;
  rowHeight: number;
}): { rawBeatDelta: number; rawPitchDelta: number } {
  return {
    rawBeatDelta: input.deltaXPx / input.pixelsPerBeat,
    rawPitchDelta: -input.deltaYPx / input.rowHeight,
  };
}

export function hasExceededDragThreshold(
  deltaXPx: number,
  deltaYPx: number,
  threshold = NOTE_DRAG_THRESHOLD_PX,
): boolean {
  return (
    Math.abs(deltaXPx) >= threshold || Math.abs(deltaYPx) >= threshold
  );
}
