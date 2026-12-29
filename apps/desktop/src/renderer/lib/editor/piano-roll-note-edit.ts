import { editChords, type ChordEdit, type MidiNote } from "@composer/song";
import {
  clampVelocity,
  MIDI_VELOCITY_MAX,
  MIDI_VELOCITY_MIN,
} from "../music/validation";
import {
  PIANO_HIGH_PITCH,
  PIANO_LOW_PITCH,
  PIANO_SNAP_BEATS,
  pitchToY,
  pointToPitch,
} from "./piano-roll";

export type NoteDragMode = "move" | "resize-start" | "resize-end";

/** Longest note a click adds. A finer grid adds one step instead. */
const MAX_NEW_NOTE_BEATS = 0.5;
export const MIN_NOTE_DURATION_BEATS = PIANO_SNAP_BEATS;

/** Absorbs rounding, so a third of a beat taken three times still counts as one beat. */
export const BEAT_TOLERANCE = 1e-6;
export const NOTE_EDGE_GRIP_PX = 8;
export const NOTE_DRAG_THRESHOLD_PX = 3;
export const MIN_NOTE_VISUAL_WIDTH_PX = 6;

export interface ContentRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PianoRollClipboardNote {
  beatOffset: number;
  pitchOffset: number;
  durationBeats: number;
  velocity: number;
}

export interface PianoRollNoteClipboard {
  notes: readonly PianoRollClipboardNote[];
}

export type NotePosition = Pick<MidiNote, "startBeat" | "durationBeats" | "pitch">;

export interface ClipBounds {
  clipStartBeat: number;
  clipEndBeat: number;
}

/** How firmly Quantize pulls notes to the grid, and how late it puts the off-beats. */
export interface QuantizeFeel {
  /** 0 leaves notes where they are, 1 moves them all the way. */
  strength: number;
  /** 0 is straight, 1 is a full triplet feel. */
  swing: number;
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

export function snapBeat(
  beat: number,
  snap: number | null = PIANO_SNAP_BEATS,
): number {
  if (snap === null || snap <= 0) return beat;
  return Math.round(beat / snap) * snap;
}

export function snapPitchDelta(delta: number): number {
  return Math.round(delta);
}

export function newNoteDurationBeats(snapBeats: number | null): number {
  return Math.min(MAX_NEW_NOTE_BEATS, snapBeats ?? MAX_NEW_NOTE_BEATS);
}

/** Resizing never makes a note shorter than this, nor lengthens one that already is. */
function minResizedDuration(note: MidiNote, snapBeats: number | null): number {
  return Math.min(
    MIN_NOTE_DURATION_BEATS,
    note.durationBeats,
    snapBeats ?? MIN_NOTE_DURATION_BEATS,
  );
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
  notes: readonly NotePosition[],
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
  snapBeats: number | null = PIANO_SNAP_BEATS,
): MoveDelta {
  const selected = getSelectedNotes(notes, selectedIds);
  const aggregate = getNoteAggregateBounds(selected);
  if (!aggregate) return { beatDelta: 0, pitchDelta: 0 };

  let beatDelta = snapBeat(rawBeatDelta, snapBeats);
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
  snapBeats: number | null = PIANO_SNAP_BEATS,
): MidiNote {
  const originalEnd = noteEndBeat(note);
  const snappedStart = snapBeat(targetStartBeat, snapBeats);
  const clampedStart = Math.max(
    bounds.clipStartBeat,
    Math.min(snappedStart, originalEnd - minResizedDuration(note, snapBeats)),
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
  snapBeats: number | null = PIANO_SNAP_BEATS,
): MidiNote {
  const start = note.startBeat;
  const snappedEnd = snapBeat(targetEndBeat, snapBeats);
  const clampedEnd = Math.min(
    bounds.clipEndBeat,
    Math.max(snappedEnd, start + minResizedDuration(note, snapBeats)),
  );
  return {
    ...note,
    durationBeats: clampedEnd - start,
  };
}

export function buildNoteDragPreviewAtClient(input: {
  startNotes: readonly MidiNote[];
  mode: NoteDragMode;
  grabbedNoteId: string;
  selectedIds: readonly string[];
  startClientX: number;
  startClientY: number;
  clientX: number;
  clientY: number;
  pixelsPerBeat: number;
  rowHeight: number;
  bounds: ClipBounds;
  snapBeats?: number | null;
}): MidiNote[] {
  const { rawBeatDelta, rawPitchDelta } = pointerDeltaToEditDeltas({
    deltaXPx: input.clientX - input.startClientX,
    deltaYPx: input.clientY - input.startClientY,
    pixelsPerBeat: input.pixelsPerBeat,
    rowHeight: input.rowHeight,
  });
  return applyNoteDragEdit({
    notes: input.startNotes,
    mode: input.mode,
    grabbedNoteId: input.grabbedNoteId,
    selectedIds: input.selectedIds,
    rawBeatDelta,
    rawPitchDelta,
    bounds: input.bounds,
    snapBeats: input.snapBeats,
  });
}

export function applyNoteDragEdit(input: {
  notes: readonly MidiNote[];
  mode: NoteDragMode;
  grabbedNoteId: string;
  selectedIds: readonly string[];
  rawBeatDelta: number;
  rawPitchDelta: number;
  bounds: ClipBounds;
  snapBeats?: number | null;
}): MidiNote[] {
  const {
    notes,
    mode,
    grabbedNoteId,
    selectedIds,
    rawBeatDelta,
    rawPitchDelta,
    bounds,
    snapBeats = PIANO_SNAP_BEATS,
  } = input;

  if (mode === "move") {
    const delta = clampMoveDelta(
      notes,
      selectedIds,
      rawBeatDelta,
      rawPitchDelta,
      bounds,
      snapBeats,
    );
    return applyMoveEdit(notes, selectedIds, delta);
  }

  const grabbed = notes.find((note) => note.id === grabbedNoteId);
  if (!grabbed) return [...notes];

  if (mode === "resize-start") {
    const updated = applyResizeStartEdit(
      grabbed,
      grabbed.startBeat + snapBeat(rawBeatDelta, snapBeats),
      bounds,
      snapBeats,
    );
    return notes.map((note) => (note.id === grabbedNoteId ? updated : note));
  }

  const updated = applyResizeEndEdit(
    grabbed,
    noteEndBeat(grabbed) + snapBeat(rawBeatDelta, snapBeats),
    bounds,
    snapBeats,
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

/** Strummed notes stay the same notes. An arpeggio has new ones instead of those selected. */
export function editSelectedChords(
  notes: readonly MidiNote[],
  selectedIds: readonly string[],
  edit: ChordEdit,
): { notes: MidiNote[]; selectedIds: string[] } {
  const selected = new Set(selectedIds);
  const edited = new Map(
    editChords(getSelectedNotes(notes, selectedIds), edit).map((note) => [note.id, note]),
  );
  const kept = notes.flatMap((note) => (selected.has(note.id) ? (edited.get(note.id) ?? []) : note));
  const keptIds = new Set(kept.map(({ id }) => id));
  return {
    notes: [...kept, ...[...edited.values()].filter(({ id }) => !keptIds.has(id))],
    selectedIds: [...edited.keys()],
  };
}

export function setSelectedNotesVelocity(
  notes: readonly MidiNote[],
  selectedIds: readonly string[],
  velocity: number,
): MidiNote[] {
  if (selectedIds.length === 0) return [...notes];
  const selected = new Set(selectedIds);
  const nextVelocity = clampVelocity(velocity);
  return notes.map((note) =>
    selected.has(note.id) ? { ...note, velocity: nextVelocity } : note,
  );
}

/** Stop a group at the loudest or softest velocity, so its accents never flatten. */
export function clampVelocityDelta(
  selectedNotes: readonly MidiNote[],
  delta: number,
): number {
  if (selectedNotes.length === 0) return 0;
  const velocities = selectedNotes.map((note) => note.velocity);
  const lowest = MIDI_VELOCITY_MIN - Math.min(...velocities);
  const highest = MIDI_VELOCITY_MAX - Math.max(...velocities);
  return Math.min(highest, Math.max(lowest, Math.round(delta)));
}

export function shiftSelectedNotesVelocity(
  notes: readonly MidiNote[],
  selectedIds: readonly string[],
  delta: number,
): MidiNote[] {
  const selected = new Set(selectedIds);
  const shift = clampVelocityDelta(getSelectedNotes(notes, selectedIds), delta);
  return notes.map((note) =>
    selected.has(note.id) ? { ...note, velocity: note.velocity + shift } : note,
  );
}

export function scaleSelectedNotesVelocity(
  notes: readonly MidiNote[],
  selectedIds: readonly string[],
  factor: number,
): MidiNote[] {
  if (selectedIds.length === 0) return [...notes];
  const selected = new Set(selectedIds);
  return notes.map((note) =>
    selected.has(note.id)
      ? { ...note, velocity: clampVelocity(Math.round(note.velocity * factor)) }
      : note,
  );
}

/** Nearest grid line, with every second line pushed late by the swing. */
export function snapBeatWithSwing(
  beat: number,
  snapBeats: number,
  swing: number,
): number {
  if (swing === 0) return snapBeat(beat, snapBeats);
  const pairStart = Math.floor(beat / (snapBeats * 2)) * snapBeats * 2;
  const offBeat = pairStart + snapBeats * (1 + swing / 3);
  const nextPair = pairStart + snapBeats * 2;
  if (beat < (pairStart + offBeat) / 2) return pairStart;
  return beat < (offBeat + nextPair) / 2 ? offBeat : nextPair;
}

export function quantizeSelectedNotes(
  notes: readonly MidiNote[],
  selectedIds: readonly string[],
  snapBeats: number | null,
  bounds: ClipBounds,
  { strength, swing }: QuantizeFeel = { strength: 1, swing: 0 },
): MidiNote[] {
  if (selectedIds.length === 0 || snapBeats === null || snapBeats <= 0) {
    return [...notes];
  }

  const selected = new Set(selectedIds);
  return notes.map((note) => {
    if (!selected.has(note.id)) return note;
    const maxStartBeat = Math.max(
      bounds.clipStartBeat,
      bounds.clipEndBeat - note.durationBeats,
    );
    const gridBeat = snapBeatWithSwing(note.startBeat, snapBeats, swing);
    const targetBeat = note.startBeat * (1 - strength) + gridBeat * strength;
    const startBeat = Math.min(
      maxStartBeat,
      Math.max(bounds.clipStartBeat, targetBeat),
    );
    return { ...note, startBeat };
  });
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

export function normalizeContentRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  bounds?: { width: number; height: number },
): ContentRect {
  let left = Math.min(x1, x2);
  let right = Math.max(x1, x2);
  let top = Math.min(y1, y2);
  let bottom = Math.max(y1, y2);

  if (bounds) {
    left = Math.max(0, Math.min(left, bounds.width));
    right = Math.max(0, Math.min(right, bounds.width));
    top = Math.max(0, Math.min(top, bounds.height));
    bottom = Math.max(0, Math.min(bottom, bounds.height));
  }

  return { left, top, right, bottom };
}

export function rectsIntersect(a: ContentRect, b: ContentRect): boolean {
  return (
    a.left < b.right &&
    a.right > b.left &&
    a.top < b.bottom &&
    a.bottom > b.top
  );
}

export function noteToVisualRect(input: {
  note: NotePosition;
  clipStartBeat: number;
  pixelsPerBeat: number;
  rowHeight: number;
}): ContentRect {
  const relBeat = input.note.startBeat - input.clipStartBeat;
  const noteHeight = input.rowHeight - 2;
  const left = relBeat * input.pixelsPerBeat;
  const width = Math.max(
    input.note.durationBeats * input.pixelsPerBeat,
    MIN_NOTE_VISUAL_WIDTH_PX,
  );
  const top = pitchToY(input.note.pitch, input.rowHeight) + 1;
  return {
    left,
    top,
    right: left + width,
    bottom: top + noteHeight,
  };
}

export function getNotesInMarquee(input: {
  notes: readonly MidiNote[];
  marquee: ContentRect;
  clipStartBeat: number;
  pixelsPerBeat: number;
  rowHeight: number;
}): string[] {
  const ids: string[] = [];
  for (const note of input.notes) {
    const rect = noteToVisualRect({
      note,
      clipStartBeat: input.clipStartBeat,
      pixelsPerBeat: input.pixelsPerBeat,
      rowHeight: input.rowHeight,
    });
    if (rectsIntersect(rect, input.marquee)) {
      ids.push(note.id);
    }
  }
  return ids;
}

export function applyMarqueeSelection(
  existingIds: readonly string[],
  marqueeIds: readonly string[],
  additive: boolean,
): string[] {
  if (!additive) return [...marqueeIds];
  const merged = new Set(existingIds);
  for (const id of marqueeIds) {
    merged.add(id);
  }
  return [...merged];
}

export function normalizeNotesForClipboard(
  notes: readonly MidiNote[],
): PianoRollNoteClipboard | null {
  if (notes.length === 0) return null;
  const bounds = getNoteAggregateBounds(notes);
  if (!bounds) return null;

  const anchorBeat = bounds.minStartBeat;
  const anchorPitch = bounds.maxPitch;

  return {
    notes: notes.map((note) => ({
      beatOffset: note.startBeat - anchorBeat,
      pitchOffset: anchorPitch - note.pitch,
      durationBeats: note.durationBeats,
      velocity: note.velocity,
    })),
  };
}

/** Moves the notes together so that they fit. A group longer than the clip starts with it. */
export function clampNoteGroupToBounds<T extends NotePosition>(
  notes: readonly T[],
  bounds: ClipBounds,
): T[] {
  const aggregate = getNoteAggregateBounds(notes);
  if (!aggregate || notes.length === 0) return [...notes];

  let beatDelta = 0;
  let pitchDelta = 0;

  if (aggregate.maxEndBeat > bounds.clipEndBeat) {
    beatDelta = bounds.clipEndBeat - aggregate.maxEndBeat;
  }
  if (aggregate.minStartBeat + beatDelta < bounds.clipStartBeat) {
    beatDelta = bounds.clipStartBeat - aggregate.minStartBeat;
  }
  if (aggregate.minPitch + pitchDelta < PIANO_LOW_PITCH) {
    pitchDelta = PIANO_LOW_PITCH - aggregate.minPitch;
  }
  if (aggregate.maxPitch + pitchDelta > PIANO_HIGH_PITCH) {
    pitchDelta = PIANO_HIGH_PITCH - aggregate.maxPitch;
  }

  if (beatDelta === 0 && pitchDelta === 0) return [...notes];

  return notes.map((note) => ({
    ...note,
    startBeat: note.startBeat + beatDelta,
    pitch: note.pitch + pitchDelta,
  }));
}

/** Shortens notes that run past the end of the clip, and leaves out those that start there. */
export function trimNotesToClipEnd<T extends NotePosition>(
  notes: readonly T[],
  { clipEndBeat }: ClipBounds,
): T[] {
  return notes.flatMap((note) => {
    if (note.startBeat >= clipEndBeat - BEAT_TOLERANCE) return [];
    if (noteEndBeat(note) <= clipEndBeat) return [note];
    return [{ ...note, durationBeats: clipEndBeat - note.startBeat }];
  });
}

export function buildPastedNotes(input: {
  clipboard: PianoRollNoteClipboard;
  anchorBeat: number;
  anchorPitch: number;
  bounds: ClipBounds;
}): Omit<MidiNote, "id">[] {
  const draft = input.clipboard.notes.map((entry) => ({
    pitch: input.anchorPitch - entry.pitchOffset,
    startBeat: input.anchorBeat + entry.beatOffset,
    durationBeats: entry.durationBeats,
    velocity: entry.velocity,
  }));

  return trimNotesToClipEnd(clampNoteGroupToBounds(draft, input.bounds), input.bounds);
}

export function clientPointToGridContent(input: {
  clientX: number;
  clientY: number;
  gridRect: Pick<DOMRect, "left" | "top" | "width" | "height">;
}): { x: number; y: number } {
  return {
    x: input.clientX - input.gridRect.left,
    y: input.clientY - input.gridRect.top,
  };
}

export function gridContentPointToSnappedBeatPitch(input: {
  x: number;
  y: number;
  clipStartBeat: number;
  clipDurationBeats: number;
  pixelsPerBeat: number;
  rowHeight: number;
  snapBeats?: number | null;
}): { beat: number; pitch: number } {
  const beat = input.clipStartBeat + input.x / input.pixelsPerBeat;
  const pitch = pointToPitch(input.y, input.rowHeight);
  const snapBeats =
    input.snapBeats === undefined ? PIANO_SNAP_BEATS : input.snapBeats;
  const minDuration = snapBeats === null || snapBeats <= 0 ? 0 : snapBeats;
  const snappedBeat = Math.min(
    input.clipStartBeat + input.clipDurationBeats - minDuration,
    Math.max(input.clipStartBeat, snapBeat(beat, snapBeats)),
  );
  return { beat: snappedBeat, pitch };
}
