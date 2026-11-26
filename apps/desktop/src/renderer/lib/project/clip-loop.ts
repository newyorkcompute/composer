import type { AudioClip, Beat, MidiClip, MidiNote } from "./types";

export const MIN_LOOP_LENGTH_BEATS = 0.25;
export const MIN_AUDIO_LOOP_LENGTH_BEATS = 0.001;
/** Hard cap on overlap materialization; callers must pass an explicit maxNotes ≤ this. */
export const MAX_OVERLAPPING_NOTE_MATERIALIZATION = 4096;

const EPSILON = 1e-6;

export interface NormalizedAudioClipLoop {
  loopLengthBeats: Beat;
  clipEndBeat: Beat;
  isLooping: boolean;
}

export interface AudioClipLoopIteration {
  iteration: number;
  startBeat: Beat;
  durationBeats: Beat;
  clipOffsetBeats: Beat;
}

export interface NormalizedMidiClipLoop {
  loopOffsetBeats: Beat;
  loopLengthBeats: Beat;
  sourceStartBeat: Beat;
  sourceEndBeat: Beat;
  clipEndBeat: Beat;
}

export interface MaterializedOverlappingNotes {
  notes: MidiNote[];
  truncated: boolean;
  totalCount: number;
}

export interface OverlappingMidiClipStats {
  noteCountInScope: number;
  /** Unique persisted source note IDs with any overlap (not occurrence count). */
  selectedNoteCount: number;
  pitchMin: number | null;
  pitchMax: number | null;
  velocityMin: number | null;
  velocityMax: number | null;
  velocitySum: number;
  truncated: boolean;
}

interface OverlapIterationBounds {
  iterationMin: number;
  iterationMax: number;
  count: number;
}

interface NoteRunState {
  clip: MidiClip;
  loop: NormalizedMidiClipLoop;
  sourceNote: MidiNote;
  iteration: number;
  iterationMax: number;
  loopLength: number;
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

function clampBeat(value: Beat, min: Beat, max: Beat): Beat {
  return Math.min(max, Math.max(min, value));
}

function clampMaterializationLimit(maxNotes: number): number {
  if (!Number.isFinite(maxNotes) || maxNotes <= 0) return 0;
  return Math.min(Math.floor(maxNotes), MAX_OVERLAPPING_NOTE_MATERIALIZATION);
}

function sourceNoteInLoopWindow(note: MidiNote, loop: NormalizedMidiClipLoop): boolean {
  return (
    note.startBeat < loop.sourceEndBeat &&
    note.startBeat + note.durationBeats > loop.sourceStartBeat
  );
}

function sourceNoteOverlapsRange(
  note: MidiNote,
  rangeStartBeat: Beat,
  rangeEndBeat: Beat,
): boolean {
  return note.startBeat < rangeEndBeat && note.startBeat + note.durationBeats > rangeStartBeat;
}

function overlapIterationBounds(
  note: MidiNote,
  loopLength: number,
  maxIteration: number,
  rangeStartBeat: Beat,
  rangeEndBeat: Beat,
): OverlapIterationBounds | null {
  const iterationMin = Math.max(
    0,
    Math.floor((rangeStartBeat - note.startBeat - note.durationBeats) / loopLength) + 1,
  );
  const iterationMax = Math.min(
    maxIteration,
    Math.floor((rangeEndBeat - note.startBeat - EPSILON) / loopLength),
  );
  if (iterationMin > iterationMax) return null;
  return {
    iterationMin,
    iterationMax,
    count: iterationMax - iterationMin + 1,
  };
}

function runStartBeat(run: NoteRunState): Beat {
  return run.sourceNote.startBeat + run.iteration * run.loopLength;
}

function compareRuns(a: NoteRunState, b: NoteRunState): number {
  const startDelta = runStartBeat(a) - runStartBeat(b);
  if (startDelta !== 0) return startDelta;
  return a.sourceNote.pitch - b.sourceNote.pitch;
}

function materializeRunOccurrence(run: NoteRunState): MidiNote | null {
  const startBeat = runStartBeat(run);
  const endBeat = startBeat + run.sourceNote.durationBeats;
  if (startBeat >= run.loop.clipEndBeat || endBeat <= run.clip.startBeat) return null;

  const durationBeats = Math.min(run.sourceNote.durationBeats, run.loop.clipEndBeat - startBeat);
  if (durationBeats <= EPSILON) return null;

  return {
    ...run.sourceNote,
    id:
      run.iteration === 0
        ? run.sourceNote.id
        : `${run.sourceNote.id}-loop-${run.iteration}`,
    startBeat,
    durationBeats,
  };
}

function pushOverlappingNote(
  notes: MidiNote[],
  note: MidiNote,
  iteration: number,
  clipEndBeat: Beat,
  clipStartBeat: Beat,
): void {
  const endBeat = note.startBeat + note.durationBeats;
  if (note.startBeat >= clipEndBeat || endBeat <= clipStartBeat) return;
  notes.push({
    ...note,
    id: iteration === 0 ? note.id : `${note.id}-loop-${iteration}`,
    startBeat: note.startBeat,
    durationBeats: Math.min(note.durationBeats, clipEndBeat - note.startBeat),
  });
}

function collectNoteRuns(
  clip: MidiClip,
  rangeStartBeat: Beat,
  rangeEndBeat: Beat,
): NoteRunState[] {
  if (rangeEndBeat <= rangeStartBeat) return [];

  const loop = normalizeMidiClipLoop(clip);
  const runs: NoteRunState[] = [];

  if (!isMidiClipLooping(clip)) {
    for (const sourceNote of clip.notes) {
      if (!sourceNoteOverlapsRange(sourceNote, rangeStartBeat, rangeEndBeat)) continue;
      runs.push({
        clip,
        loop,
        sourceNote,
        iteration: 0,
        iterationMax: 0,
        loopLength: 0,
      });
    }
    return runs;
  }

  const maxIteration = Math.max(
    0,
    Math.ceil((loop.clipEndBeat - loop.sourceStartBeat) / loop.loopLengthBeats) - 1,
  );
  const loopLength = loop.loopLengthBeats;

  for (const sourceNote of clip.notes) {
    if (!sourceNoteInLoopWindow(sourceNote, loop)) continue;
    const bounds = overlapIterationBounds(
      sourceNote,
      loopLength,
      maxIteration,
      rangeStartBeat,
      rangeEndBeat,
    );
    if (!bounds) continue;
    runs.push({
      clip,
      loop,
      sourceNote,
      iteration: bounds.iterationMin,
      iterationMax: bounds.iterationMax,
      loopLength,
    });
  }

  return runs;
}

function countOverlappingOccurrences(
  clip: MidiClip,
  rangeStartBeat: Beat,
  rangeEndBeat: Beat,
): number {
  if (rangeEndBeat <= rangeStartBeat) return 0;

  const loop = normalizeMidiClipLoop(clip);

  if (!isMidiClipLooping(clip)) {
    let count = 0;
    for (const sourceNote of clip.notes) {
      if (sourceNoteOverlapsRange(sourceNote, rangeStartBeat, rangeEndBeat)) {
        count += 1;
      }
    }
    return count;
  }

  const maxIteration = Math.max(
    0,
    Math.ceil((loop.clipEndBeat - loop.sourceStartBeat) / loop.loopLengthBeats) - 1,
  );
  let totalCount = 0;
  for (const sourceNote of clip.notes) {
    if (!sourceNoteInLoopWindow(sourceNote, loop)) continue;
    const bounds = overlapIterationBounds(
      sourceNote,
      loop.loopLengthBeats,
      maxIteration,
      rangeStartBeat,
      rangeEndBeat,
    );
    if (bounds) totalCount += bounds.count;
  }
  return totalCount;
}

/**
 * Exact overlap stats in O(sourceNotes) without materializing loop occurrences.
 * noteCountInScope counts audible occurrences; selectedNoteCount counts each
 * selected persisted source note at most once when it has any overlap.
 */
export function computeOverlappingMidiClipStats(
  clip: MidiClip,
  rangeStartBeat: Beat,
  rangeEndBeat: Beat,
  selectedSourceNoteIds: ReadonlySet<string>,
  pathologicalThreshold = MAX_OVERLAPPING_NOTE_MATERIALIZATION,
): OverlappingMidiClipStats {
  if (rangeEndBeat <= rangeStartBeat) {
    return {
      noteCountInScope: 0,
      selectedNoteCount: 0,
      pitchMin: null,
      pitchMax: null,
      velocityMin: null,
      velocityMax: null,
      velocitySum: 0,
      truncated: false,
    };
  }

  const loop = normalizeMidiClipLoop(clip);
  let noteCountInScope = 0;
  let selectedNoteCount = 0;
  let pitchMin: number | null = null;
  let pitchMax: number | null = null;
  let velocityMin: number | null = null;
  let velocityMax: number | null = null;
  let velocitySum = 0;

  const accumulateSource = (sourceNote: MidiNote, occurrenceCount: number) => {
    noteCountInScope += occurrenceCount;
    if (selectedSourceNoteIds.has(sourceNote.id)) {
      selectedNoteCount += 1;
    }
    pitchMin = pitchMin == null ? sourceNote.pitch : Math.min(pitchMin, sourceNote.pitch);
    pitchMax = pitchMax == null ? sourceNote.pitch : Math.max(pitchMax, sourceNote.pitch);
    velocityMin =
      velocityMin == null ? sourceNote.velocity : Math.min(velocityMin, sourceNote.velocity);
    velocityMax =
      velocityMax == null ? sourceNote.velocity : Math.max(velocityMax, sourceNote.velocity);
    velocitySum += sourceNote.velocity * occurrenceCount;
  };

  if (!isMidiClipLooping(clip)) {
    for (const sourceNote of clip.notes) {
      if (sourceNoteOverlapsRange(sourceNote, rangeStartBeat, rangeEndBeat)) {
        accumulateSource(sourceNote, 1);
      }
    }
  } else {
    const maxIteration = Math.max(
      0,
      Math.ceil((loop.clipEndBeat - loop.sourceStartBeat) / loop.loopLengthBeats) - 1,
    );
    for (const sourceNote of clip.notes) {
      if (!sourceNoteInLoopWindow(sourceNote, loop)) continue;
      const bounds = overlapIterationBounds(
        sourceNote,
        loop.loopLengthBeats,
        maxIteration,
        rangeStartBeat,
        rangeEndBeat,
      );
      if (bounds) accumulateSource(sourceNote, bounds.count);
    }
  }

  return {
    noteCountInScope,
    selectedNoteCount,
    pitchMin: noteCountInScope > 0 ? pitchMin : null,
    pitchMax: noteCountInScope > 0 ? pitchMax : null,
    velocityMin: noteCountInScope > 0 ? velocityMin : null,
    velocityMax: noteCountInScope > 0 ? velocityMax : null,
    velocitySum,
    truncated: noteCountInScope > pathologicalThreshold,
  };
}

/**
 * Persisted source note IDs with at least one overlapping occurrence in range.
 * O(sourceNotes); maps loop timeline positions back to editable source ids.
 */
export function sourceNoteIdsOverlappingRange(
  clip: MidiClip,
  rangeStartBeat: Beat,
  rangeEndBeat: Beat,
): string[] {
  if (rangeEndBeat <= rangeStartBeat) return [];

  const loop = normalizeMidiClipLoop(clip);

  if (!isMidiClipLooping(clip)) {
    const ids: string[] = [];
    for (const sourceNote of clip.notes) {
      if (sourceNoteOverlapsRange(sourceNote, rangeStartBeat, rangeEndBeat)) {
        ids.push(sourceNote.id);
      }
    }
    return ids;
  }

  const maxIteration = Math.max(
    0,
    Math.ceil((loop.clipEndBeat - loop.sourceStartBeat) / loop.loopLengthBeats) - 1,
  );
  const ids: string[] = [];

  for (const sourceNote of clip.notes) {
    if (!sourceNoteInLoopWindow(sourceNote, loop)) continue;
    const bounds = overlapIterationBounds(
      sourceNote,
      loop.loopLengthBeats,
      maxIteration,
      rangeStartBeat,
      rangeEndBeat,
    );
    if (bounds) ids.push(sourceNote.id);
  }

  return ids;
}

class RunMinHeap {
  private readonly items: NoteRunState[] = [];

  get size(): number {
    return this.items.length;
  }

  push(run: NoteRunState): void {
    this.items.push(run);
    this.bubbleUp(this.items.length - 1);
  }

  pop(): NoteRunState | undefined {
    if (this.items.length === 0) return undefined;
    const top = this.items[0];
    const last = this.items.pop();
    if (last && this.items.length > 0) {
      this.items[0] = last;
      this.bubbleDown(0);
    }
    return top;
  }

  private bubbleUp(index: number): void {
    let current = index;
    while (current > 0) {
      const parent = Math.floor((current - 1) / 2);
      if (compareRuns(this.items[current], this.items[parent]) >= 0) break;
      [this.items[current], this.items[parent]] = [this.items[parent], this.items[current]];
      current = parent;
    }
  }

  private bubbleDown(index: number): void {
    let current = index;
    while (true) {
      const left = current * 2 + 1;
      const right = left + 1;
      let smallest = current;
      if (left < this.items.length && compareRuns(this.items[left], this.items[smallest]) < 0) {
        smallest = left;
      }
      if (right < this.items.length && compareRuns(this.items[right], this.items[smallest]) < 0) {
        smallest = right;
      }
      if (smallest === current) break;
      [this.items[current], this.items[smallest]] = [this.items[smallest], this.items[current]];
      current = smallest;
    }
  }
}

function materializeFromRuns(
  runs: readonly NoteRunState[],
  maxNotes: number,
  totalCount: number,
): MaterializedOverlappingNotes {
  const limit = clampMaterializationLimit(maxNotes);
  if (limit === 0 || runs.length === 0) {
    return {
      notes: [],
      truncated: totalCount > 0,
      totalCount,
    };
  }

  const heap = new RunMinHeap();
  for (const run of runs) {
    heap.push({ ...run });
  }

  const notes: MidiNote[] = [];
  while (notes.length < limit && heap.size > 0) {
    const run = heap.pop();
    if (!run) break;

    const materialized = materializeRunOccurrence(run);
    if (materialized) notes.push(materialized);

    if (run.iteration < run.iterationMax) {
      run.iteration += 1;
      heap.push(run);
    }
  }

  return {
    notes,
    truncated: totalCount > notes.length,
    totalCount,
  };
}

/**
 * Materialize earliest overlapping notes in chronological order without enumerating
 * every loop occurrence. Complexity: O(sourceNotes log sourceNotes + maxNotes log sourceNotes).
 */
export function expandedMidiClipNotesOverlappingRange(
  clip: MidiClip,
  rangeStartBeat: Beat,
  rangeEndBeat: Beat,
  maxNotes: number,
): MaterializedOverlappingNotes {
  if (rangeEndBeat <= rangeStartBeat) {
    return { notes: [], truncated: false, totalCount: 0 };
  }

  const totalCount = countOverlappingOccurrences(clip, rangeStartBeat, rangeEndBeat);
  const runs = collectNoteRuns(clip, rangeStartBeat, rangeEndBeat);
  return materializeFromRuns(runs, maxNotes, totalCount);
}

/** Merge overlapping notes across clips in chronological order. */
export function materializeOverlappingMidiClipsNotes(
  clips: readonly MidiClip[],
  rangeStartBeat: Beat,
  rangeEndBeat: Beat,
  maxNotes: number,
): MaterializedOverlappingNotes {
  if (rangeEndBeat <= rangeStartBeat) {
    return { notes: [], truncated: false, totalCount: 0 };
  }

  let totalCount = 0;
  const runs: NoteRunState[] = [];
  for (const clip of clips) {
    totalCount += countOverlappingOccurrences(clip, rangeStartBeat, rangeEndBeat);
    runs.push(...collectNoteRuns(clip, rangeStartBeat, rangeEndBeat));
  }

  return materializeFromRuns(runs, maxNotes, totalCount);
}

export function expandedMidiClipNotes(clip: MidiClip): MidiNote[] {
  const loop = normalizeMidiClipLoop(clip);
  if (!isMidiClipLooping(clip)) return [...clip.notes];

  const sourceNotes = clip.notes.filter((note) => sourceNoteInLoopWindow(note, loop));
  const notes: MidiNote[] = [];
  const iterations = Math.ceil(
    (loop.clipEndBeat - loop.sourceStartBeat) / loop.loopLengthBeats,
  );

  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const offset = iteration * loop.loopLengthBeats;
    for (const note of sourceNotes) {
      pushOverlappingNote(
        notes,
        { ...note, startBeat: note.startBeat + offset },
        iteration,
        loop.clipEndBeat,
        clip.startBeat,
      );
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
  const sourceNotes = clip.notes.filter((note) => sourceNoteInLoopWindow(note, loop));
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
      pushOverlappingNote(
        notes,
        { ...note, startBeat: note.startBeat + offset },
        iteration,
        loop.clipEndBeat,
        clip.startBeat,
      );
    }
  }

  return notes.filter((note) => note.durationBeats > EPSILON);
}

export function sourceDurationForMidiClip(clip: MidiClip): Beat {
  return normalizeMidiClipLoop(clip).loopLengthBeats;
}

export function normalizeAudioClipLoop(
  clip: Pick<AudioClip, "startBeat" | "durationBeats" | "loopLengthBeats">,
): NormalizedAudioClipLoop {
  const duration = Math.max(MIN_AUDIO_LOOP_LENGTH_BEATS, clip.durationBeats);
  const loopLengthBeats = clampBeat(
    clip.loopLengthBeats ?? duration,
    MIN_AUDIO_LOOP_LENGTH_BEATS,
    duration,
  );
  return {
    loopLengthBeats,
    clipEndBeat: clip.startBeat + duration,
    isLooping: loopLengthBeats < duration - EPSILON,
  };
}

export function isAudioClipLooping(
  clip: Pick<AudioClip, "startBeat" | "durationBeats" | "loopLengthBeats">,
): boolean {
  return normalizeAudioClipLoop(clip).isLooping;
}

export function sourceDurationForAudioClip(
  clip: Pick<AudioClip, "startBeat" | "durationBeats" | "loopLengthBeats">,
): Beat {
  return normalizeAudioClipLoop(clip).loopLengthBeats;
}

export function audioClipLoopSeparatorBeats(
  clip: Pick<AudioClip, "startBeat" | "durationBeats" | "loopLengthBeats">,
): Beat[] {
  const loop = normalizeAudioClipLoop(clip);
  if (!loop.isLooping) return [];
  const count = Math.floor(clip.durationBeats / loop.loopLengthBeats);
  const separators: Beat[] = [];
  for (let index = 1; index <= count; index += 1) {
    const beat = index * loop.loopLengthBeats;
    if (beat < clip.durationBeats - EPSILON) {
      separators.push(beat);
    }
  }
  return separators;
}

export function expandedAudioClipIterations(
  clip: Pick<AudioClip, "startBeat" | "durationBeats" | "loopLengthBeats">,
): AudioClipLoopIteration[] {
  if (clip.durationBeats <= 0) return [];
  const loop = normalizeAudioClipLoop(clip);
  if (!loop.isLooping) {
    return [
      {
        iteration: 0,
        startBeat: clip.startBeat,
        durationBeats: clip.durationBeats,
        clipOffsetBeats: 0,
      },
    ];
  }

  const iterations: AudioClipLoopIteration[] = [];
  const count = Math.ceil(clip.durationBeats / loop.loopLengthBeats);
  for (let iteration = 0; iteration < count; iteration += 1) {
    const clipOffsetBeats = iteration * loop.loopLengthBeats;
    const durationBeats = Math.min(
      loop.loopLengthBeats,
      clip.durationBeats - clipOffsetBeats,
    );
    if (durationBeats <= EPSILON) break;
    iterations.push({
      iteration,
      startBeat: clip.startBeat + clipOffsetBeats,
      durationBeats,
      clipOffsetBeats,
    });
  }
  return iterations;
}
