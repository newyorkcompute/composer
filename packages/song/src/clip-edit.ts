import {
  expandedMidiClipNotes,
  normalizeMidiClipLoop,
  selectMidiClipTake,
  sourceDurationForMidiClip,
  withNewTakeNoteIds,
  type AudioClip,
  type Beat,
  type ClipId,
  type MidiClip,
  type MidiNote,
  type NoteId,
  type Project,
  type ProjectPatch,
  type TrackId,
} from "./index";
import { createClipId, createNoteId } from "./helpers";
import { splitClipEnvelopeAtBeat, type SplitClipEnvelope } from "./clip-envelope";
import { snapBeatsForMode, type SnapMode } from "./snap-grid";
import { barBeats } from "./time-signature";

export { snapBeatsForMode, type SnapMode } from "./snap-grid";

export const CLIP_SNAP_BEATS = 0.25;

export interface BeatInterval {
  startBeat: Beat;
  endBeat: Beat;
}

export interface ClipGroupItem {
  kind: "midi" | "audio";
  trackId: TrackId;
  trackIndex: number;
  clip: MidiClip | AudioClip;
}

export interface ClipGroupMoveResult {
  items: ClipGroupItem[];
  deltaBeats: Beat;
}

interface ClipClipboardPlace {
  trackOffset: number;
  beatOffset: Beat;
}

export type ClipClipboardEntry = ClipClipboardPlace &
  ({ kind: "midi"; clip: MidiClip } | { kind: "audio"; clip: AudioClip });

export interface ClipClipboard {
  entries: readonly ClipClipboardEntry[];
}

export interface DestinationTrackRef {
  id: TrackId;
  kind: "midi" | "audio";
}

export interface ClipPatchBatch {
  patches: ProjectPatch[];
  newClipIds: ClipId[];
}

export interface EmptyMidiClipPatchInput {
  trackId: TrackId;
  startBeat: Beat;
  beatsPerBar: number;
  maxBeat: Beat;
  createClipId?: () => ClipId;
}

export type ClipDeletePatch =
  | { type: "removeMidiClip"; trackId: TrackId; clipId: ClipId }
  | { type: "removeAudioClip"; trackId: TrackId; clipId: ClipId };

export interface ClipDeletePatchesResult {
  patches: ClipDeletePatch[];
  removedClipIds: ClipId[];
  skippedLockedClipIds: ClipId[];
}

export interface MidiSplitResult {
  left: MidiClip;
  right: MidiClip;
}

export interface AudioSplitResult {
  left: AudioClip;
  right: AudioClip;
  /** Continuation looped clip emitted when splitting a looped audio clip mid-cycle with further cycles remaining. */
  trailing?: AudioClip;
}

export const MIN_CLIP_DURATION_BEATS = 0.001;
const EPSILON = 1e-6;

export function snapClipBeat(beat: Beat, snap: Beat | null = CLIP_SNAP_BEATS): Beat {
  if (snap === null || snap <= 0) return beat;
  return Math.round(beat / snap) * snap;
}

export function snapClipBeatForward(
  beat: Beat,
  snap: Beat | null = CLIP_SNAP_BEATS,
): Beat {
  if (snap === null || snap <= 0) return beat;
  return Math.ceil((beat - EPSILON) / snap) * snap;
}

export function snapBeatForMode(
  beat: Beat,
  mode: SnapMode,
  beatsPerBar: number,
): Beat {
  return snapClipBeat(beat, snapBeatsForMode(mode, beatsPerBar));
}

export function snapBeatForwardForMode(
  beat: Beat,
  mode: SnapMode,
  beatsPerBar: number,
): Beat {
  return snapClipBeatForward(beat, snapBeatsForMode(mode, beatsPerBar));
}

export function projectEndBeat(lengthBars: number, beatsPerBar: number): Beat {
  return lengthBars * beatsPerBar;
}

/**
 * Fit a clip inside the project timeline. Returns null when it cannot fit at all.
 * Partial overlap at the right edge clamps duration instead of extending the project.
 */
export function fitClipWithinProject(
  startBeat: Beat,
  durationBeats: Beat,
  lengthBars: number,
  beatsPerBar: number,
): { startBeat: Beat; durationBeats: Beat } | null {
  if (durationBeats <= 0) return null;

  const endBeat = projectEndBeat(lengthBars, beatsPerBar);
  if (startBeat >= endBeat) return null;

  const maxDuration = endBeat - startBeat;
  const fittedDuration = Math.min(durationBeats, maxDuration);
  if (fittedDuration <= 0) return null;

  return {
    startBeat,
    durationBeats: fittedDuration,
  };
}

export function moveMidiClip(
  clip: MidiClip,
  rawDeltaBeats: Beat,
  maxBeat: Beat,
  snap: Beat | null = CLIP_SNAP_BEATS,
): MidiClip {
  const delta = clampedMoveDelta(
    clip.startBeat,
    clip.durationBeats,
    rawDeltaBeats,
    maxBeat,
    snap,
  );
  if (delta === 0) return clip;
  return {
    ...clip,
    startBeat: clip.startBeat + delta,
    notes: shiftNotes(clip.notes, delta),
  };
}

export function moveAudioClip(
  clip: AudioClip,
  rawDeltaBeats: Beat,
  maxBeat: Beat,
  snap: Beat | null = CLIP_SNAP_BEATS,
): AudioClip {
  const delta = clampedMoveDelta(
    clip.startBeat,
    clip.durationBeats,
    rawDeltaBeats,
    maxBeat,
    snap,
  );
  if (delta === 0) return clip;
  return {
    ...clip,
    startBeat: clip.startBeat + delta,
  };
}

export function moveClipGroup(
  items: readonly ClipGroupItem[],
  rawDeltaBeats: Beat,
  maxBeat: Beat,
  snap: Beat | null = CLIP_SNAP_BEATS,
): ClipGroupMoveResult | null {
  if (items.length === 0) return null;

  const bounds = clipGroupBounds(items);
  const delta = clampedMoveDelta(
    bounds.minStartBeat,
    bounds.maxEndBeat - bounds.minStartBeat,
    rawDeltaBeats,
    maxBeat,
    snap,
  );
  if (delta === 0) {
    return { items: [...items], deltaBeats: 0 };
  }

  return {
    deltaBeats: delta,
    items: items.map((item) => {
      if (item.kind === "midi") {
        return {
          ...item,
          clip: moveMidiClip(item.clip as MidiClip, delta, maxBeat, null),
        };
      }
      return {
        ...item,
        clip: moveAudioClip(item.clip as AudioClip, delta, maxBeat, null),
      };
    }),
  };
}

export function buildClipGroupMovePatches(
  items: readonly ClipGroupItem[],
  rawDeltaBeats: Beat,
  maxBeat: Beat,
  snap: Beat | null = CLIP_SNAP_BEATS,
): ProjectPatch[] | null {
  const moved = moveClipGroup(items, rawDeltaBeats, maxBeat, snap);
  if (!moved || moved.deltaBeats === 0) return null;

  return moved.items.map((item) => {
    if (item.kind === "midi") {
      return {
        type: "replaceMidiClip" as const,
        trackId: item.trackId,
        clipId: item.clip.id,
        clip: item.clip as MidiClip,
      };
    }
    return {
      type: "replaceAudioClip" as const,
      trackId: item.trackId,
      clipId: item.clip.id,
      clip: item.clip as AudioClip,
    };
  });
}

export function normalizeBeatInterval(startBeat: Beat, endBeat: Beat): BeatInterval {
  return {
    startBeat: Math.min(startBeat, endBeat),
    endBeat: Math.max(startBeat, endBeat),
  };
}

export function clipIntersectsBeatInterval(
  clip: Pick<MidiClip | AudioClip, "startBeat" | "durationBeats">,
  beatInterval: BeatInterval,
): boolean {
  const clipEnd = clip.startBeat + clip.durationBeats;
  return (
    clip.startBeat < beatInterval.endBeat - EPSILON &&
    clipEnd > beatInterval.startBeat + EPSILON
  );
}

export function getClipsInMarquee(
  items: readonly ClipGroupItem[],
  beatInterval: BeatInterval,
  trackIds: ReadonlySet<TrackId | null>,
): ClipGroupItem[] {
  return items.filter(
    (item) =>
      trackIds.has(item.trackId) &&
      clipIntersectsBeatInterval(item.clip, beatInterval),
  );
}

export function normalizeClipsForClipboard(
  items: readonly ClipGroupItem[],
): ClipClipboard | null {
  if (items.length === 0) return null;

  const anchorBeat = Math.min(...items.map((item) => item.clip.startBeat));
  const anchorTrackIndex = Math.min(...items.map((item) => item.trackIndex));

  const entries = items.map((item): ClipClipboardEntry => {
    const beatOffset = item.clip.startBeat - anchorBeat;
    const trackOffset = item.trackIndex - anchorTrackIndex;

    return item.kind === "midi"
      ? { kind: "midi", trackOffset, beatOffset, clip: item.clip as MidiClip }
      : { kind: "audio", trackOffset, beatOffset, clip: item.clip as AudioClip };
  });

  return { entries };
}

export function buildPasteClipPatches(input: {
  clipboard: ClipClipboard;
  anchorBeat: Beat;
  anchorTrackIndex: number;
  destinationTracks: readonly DestinationTrackRef[];
  maxBeat: Beat;
  createClipId?: () => ClipId;
  createNoteId?: () => NoteId;
}): ClipPatchBatch | null {
  const nextClipId = input.createClipId ?? createClipId;
  const nextNoteId = input.createNoteId ?? createNoteId;

  if (!canPasteClipClipboardAt(input)) return null;

  const patches: ProjectPatch[] = [];
  const newClipIds: ClipId[] = [];

  for (const entry of input.clipboard.entries) {
    const destinationTrackId = resolveDestinationTrack(
      input.destinationTracks,
      input.anchorTrackIndex,
      entry.trackOffset,
      entry.kind,
    );
    if (!destinationTrackId) return null;

    const startBeat = input.anchorBeat + entry.beatOffset;
    const clipId = nextClipId();
    newClipIds.push(clipId);

    patches.push(
      addClipCopyPatch(
        entry,
        { id: clipId, trackId: destinationTrackId, startBeat },
        nextNoteId,
      ),
    );
  }

  return { patches, newClipIds };
}

/** Adds a copy of a clip at a place of its own, with notes of its own. */
export function addClipCopyPatch(
  source: Pick<ClipGroupItem, "kind" | "clip">,
  place: Pick<MidiClip, "id" | "trackId" | "startBeat">,
  nextNoteId: () => NoteId = createNoteId,
): ProjectPatch {
  const { trackId } = place;
  if (source.kind === "audio") {
    return { type: "addAudioClip", trackId, clip: { ...(source.clip as AudioClip), ...place } };
  }
  const original = source.clip as MidiClip;
  const clip: MidiClip = {
    ...original,
    ...place,
    notes: shiftNotes(original.notes, place.startBeat - original.startBeat).map((note) => ({
      ...note,
      id: nextNoteId(),
    })),
    otherTakes: withNewTakeNoteIds(original.otherTakes, nextNoteId),
  };
  return { type: "addMidiClip", trackId, clip };
}

/** Makes the project long enough to reach `endBeat`, if it isn't yet. */
export function extendProjectPatches(
  project: Pick<Project, "lengthBars" | "timeSignature">,
  endBeat: Beat,
): ProjectPatch[] {
  const lengthBars = Math.ceil(endBeat / barBeats(project.timeSignature) - EPSILON);
  return lengthBars > project.lengthBars ? [{ type: "extendProject", lengthBars }] : [];
}

export function canPasteClipClipboardAt(input: {
  clipboard: ClipClipboard;
  anchorBeat: Beat;
  anchorTrackIndex: number;
  destinationTracks: readonly DestinationTrackRef[];
  maxBeat: Beat;
}): boolean {
  for (const entry of input.clipboard.entries) {
    const destinationTrackId = resolveDestinationTrack(
      input.destinationTracks,
      input.anchorTrackIndex,
      entry.trackOffset,
      entry.kind,
    );
    if (!destinationTrackId) return false;

    const startBeat = input.anchorBeat + entry.beatOffset;
    const endBeat = startBeat + entry.clip.durationBeats;
    if (startBeat < 0 || endBeat > input.maxBeat + EPSILON) {
      return false;
    }
  }

  return input.clipboard.entries.length > 0;
}

export function buildEmptyMidiClipPatch(
  input: EmptyMidiClipPatchInput,
): ClipPatchBatch | null {
  const startBeat = Math.max(0, Math.min(input.startBeat, input.maxBeat));
  const durationBeats = Math.min(input.beatsPerBar * 4, input.maxBeat - startBeat);
  if (durationBeats <= EPSILON) return null;

  const clipId = (input.createClipId ?? createClipId)();
  const clip: MidiClip = {
    id: clipId,
    trackId: input.trackId,
    name: "MIDI Region",
    startBeat,
    durationBeats,
    notes: [],
    locked: false,
  };

  return {
    patches: [{ type: "addMidiClip", trackId: input.trackId, clip }],
    newClipIds: [clipId],
  };
}

export function buildDuplicateClipPatches(input: {
  items: readonly ClipGroupItem[];
  anchorBeat: Beat;
  anchorTrackIndex: number;
  destinationTracks: readonly DestinationTrackRef[];
  maxBeat: Beat;
  createClipId?: () => ClipId;
  createNoteId?: () => NoteId;
}): ClipPatchBatch | null {
  const clipboard = normalizeClipsForClipboard(input.items);
  if (!clipboard) return null;
  return buildPasteClipPatches({
    clipboard,
    anchorBeat: input.anchorBeat,
    anchorTrackIndex: input.anchorTrackIndex,
    destinationTracks: input.destinationTracks,
    maxBeat: input.maxBeat,
    createClipId: input.createClipId,
    createNoteId: input.createNoteId,
  });
}

export function buildClipDeletePatches(
  items: readonly ClipGroupItem[],
): ClipDeletePatchesResult {
  const patches: ClipDeletePatch[] = [];
  const removedClipIds: ClipId[] = [];
  const skippedLockedClipIds: ClipId[] = [];

  for (const item of items) {
    const clipId = item.clip.id;
    if (item.clip.locked) {
      skippedLockedClipIds.push(clipId);
      continue;
    }

    removedClipIds.push(clipId);
    if (item.kind === "midi") {
      patches.push({
        type: "removeMidiClip",
        trackId: item.trackId,
        clipId,
      });
      continue;
    }

    patches.push({
      type: "removeAudioClip",
      trackId: item.trackId,
      clipId,
    });
  }

  return { patches, removedClipIds, skippedLockedClipIds };
}

function splitMidiNotesAtBeat(
  clip: MidiClip,
  splitBeat: Beat,
  nextNoteId: () => NoteId,
): { leftNotes: MidiNote[]; rightNotes: MidiNote[] } {
  const leftNotes: MidiNote[] = [];
  const rightNotes: MidiNote[] = [];
  for (const note of expandedMidiClipNotes(clip)) {
    const { left, right } = partitionNoteAtBeat(note, splitBeat);
    if (left && left.durationBeats > EPSILON) leftNotes.push(left);
    if (right && right.durationBeats > EPSILON) rightNotes.push({ ...right, id: nextNoteId() });
  }
  return { leftNotes, rightNotes };
}

export function splitMidiClipAtBeat(
  clip: MidiClip,
  splitBeat: Beat,
  options: {
    createClipId?: () => ClipId;
    createNoteId?: () => NoteId;
  } = {},
): MidiSplitResult | null {
  const nextClipId = options.createClipId ?? createClipId;
  const nextNoteId = options.createNoteId ?? createNoteId;

  const clipEnd = clip.startBeat + clip.durationBeats;
  if (
    splitBeat <= clip.startBeat + EPSILON ||
    splitBeat >= clipEnd - EPSILON
  ) {
    return null;
  }

  const { leftNotes, rightNotes } = splitMidiNotesAtBeat(clip, splitBeat, nextNoteId);
  const otherTakes = clip.otherTakes?.map(({ number }) => ({
    number,
    ...splitMidiNotesAtBeat(selectMidiClipTake(clip, number), splitBeat, nextNoteId),
  }));

  const leftDuration = splitBeat - clip.startBeat;
  const rightDuration = clipEnd - splitBeat;
  if (leftDuration < MIN_CLIP_DURATION_BEATS || rightDuration < MIN_CLIP_DURATION_BEATS) {
    return null;
  }

  return {
    left: {
      ...clip,
      startBeat: clip.startBeat,
      durationBeats: leftDuration,
      notes: leftNotes,
      otherTakes: otherTakes?.map((take) => ({
        number: take.number,
        startBeat: clip.startBeat,
        notes: take.leftNotes,
      })),
      loopOffsetBeats: undefined,
      loopLengthBeats: undefined,
    },
    right: {
      ...clip,
      id: nextClipId(),
      startBeat: splitBeat,
      durationBeats: rightDuration,
      notes: rightNotes,
      otherTakes: otherTakes?.map((take) => ({
        number: take.number,
        startBeat: splitBeat,
        notes: take.rightNotes,
      })),
      loopOffsetBeats: undefined,
      loopLengthBeats: undefined,
    },
  };
}

export function buildMidiSplitPatches(
  trackId: TrackId,
  clip: MidiClip,
  splitBeat: Beat,
  options: {
    createClipId?: () => ClipId;
    createNoteId?: () => NoteId;
  } = {},
): ProjectPatch[] | null {
  const result = splitMidiClipAtBeat(clip, splitBeat, options);
  if (!result) return null;

  return [
    {
      type: "replaceMidiClip",
      trackId,
      clipId: clip.id,
      clip: result.left,
    },
    {
      type: "addMidiClip",
      trackId,
      clip: result.right,
    },
  ];
}

export function envelopeFades({
  fadeInBeats,
  fadeOutBeats,
  fadeInOffsetBeats,
  fadeOutOffsetBeats,
  fadeOutAnchorBeats,
}: SplitClipEnvelope) {
  return {
    fadeInBeats,
    fadeOutBeats,
    fadeInOffsetBeats,
    fadeOutOffsetBeats,
    fadeOutAnchorBeats,
  };
}

export function splitAudioClipAtBeat(
  clip: AudioClip,
  splitBeat: Beat,
  createId: () => ClipId = createClipId,
): AudioSplitResult | null {
  const clipEnd = clip.startBeat + clip.durationBeats;
  if (
    splitBeat <= clip.startBeat + EPSILON ||
    splitBeat >= clipEnd - EPSILON
  ) {
    return null;
  }

  const leftDuration = splitBeat - clip.startBeat;
  const rightDuration = clipEnd - splitBeat;
  if (leftDuration < MIN_CLIP_DURATION_BEATS || rightDuration < MIN_CLIP_DURATION_BEATS) {
    return null;
  }

  const splitOffset = splitBeat - clip.startBeat;
  const envelope = splitClipEnvelopeAtBeat(clip, splitOffset);
  if (!envelope) return null;

  const loopLength =
    clip.loopLengthBeats != null &&
    clip.loopLengthBeats < clip.durationBeats - MIN_CLIP_DURATION_BEATS
      ? clip.loopLengthBeats
      : undefined;
  const leftLoopLength =
    loopLength != null && leftDuration > loopLength + EPSILON ? loopLength : undefined;

  const left: AudioClip = {
    ...clip,
    durationBeats: leftDuration,
    loopLengthBeats: leftLoopLength,
    ...envelopeFades(envelope.left),
  };
  const right = {
    ...clip,
    id: createId(),
    startBeat: splitBeat,
    durationBeats: rightDuration,
    loopLengthBeats: undefined,
    ...envelopeFades(envelope.right),
  };

  if (loopLength == null) {
    return { left, right: { ...right, sourceOffsetBeats: clip.sourceOffsetBeats + splitOffset } };
  }

  const loopLengthOver = (durationBeats: Beat) =>
    durationBeats > loopLength + EPSILON ? loopLength : undefined;
  const splitPhase = splitOffset % loopLength;
  const remainingInCycle = loopLength - splitPhase;

  // The split falls between two repeats.
  if (splitPhase < MIN_CLIP_DURATION_BEATS || remainingInCycle < MIN_CLIP_DURATION_BEATS) {
    return { left, right: { ...right, loopLengthBeats: loopLengthOver(rightDuration) } };
  }

  const sourceOffsetBeats = clip.sourceOffsetBeats + splitPhase;
  const trailingDuration = rightDuration - remainingInCycle;
  if (trailingDuration < MIN_CLIP_DURATION_BEATS) {
    return { left, right: { ...right, sourceOffsetBeats } };
  }

  // The rest of the current repeat, then the repeats after it.
  const rightEnvelope = splitClipEnvelopeAtBeat(
    { ...envelope.right, durationBeats: rightDuration },
    remainingInCycle,
  );
  if (!rightEnvelope) return null;

  return {
    left,
    right: {
      ...right,
      durationBeats: remainingInCycle,
      sourceOffsetBeats,
      ...envelopeFades(rightEnvelope.left),
    },
    trailing: {
      ...clip,
      id: createId(),
      startBeat: splitBeat + remainingInCycle,
      durationBeats: trailingDuration,
      loopLengthBeats: loopLengthOver(trailingDuration),
      ...envelopeFades(rightEnvelope.right),
    },
  };
}

export function buildAudioSplitPatches(
  trackId: TrackId,
  clip: AudioClip,
  splitBeat: Beat,
  createId: () => ClipId = createClipId,
): ProjectPatch[] | null {
  const result = splitAudioClipAtBeat(clip, splitBeat, createId);
  if (!result) return null;

  const patches: ProjectPatch[] = [
    {
      type: "replaceAudioClip",
      trackId,
      clipId: clip.id,
      clip: result.left,
    },
    {
      type: "addAudioClip",
      trackId,
      clip: result.right,
    },
  ];
  if (result.trailing) {
    patches.push({
      type: "addAudioClip",
      trackId,
      clip: result.trailing,
    });
  }
  return patches;
}

export function resizeMidiClipLoop(
  clip: MidiClip,
  rawDurationBeats: Beat,
  maxBeat: Beat,
  snap: Beat | null = CLIP_SNAP_BEATS,
): MidiClip {
  const sourceDuration = sourceDurationForMidiClip(clip);
  const maxDuration = Math.max(sourceDuration, maxBeat - clip.startBeat);
  const durationBeats = clampBeat(
    snapClipBeat(rawDurationBeats, snap),
    sourceDuration,
    maxDuration,
  );
  if (durationBeats === clip.durationBeats && clip.loopLengthBeats === sourceDuration) {
    return clip;
  }

  return {
    ...clip,
    durationBeats,
    loopOffsetBeats: clip.loopOffsetBeats ?? 0,
    loopLengthBeats: sourceDuration,
  };
}

/**
 * Logic-style bottom-right trim/extend: change content length (crop/extend), exiting loop mode.
 * Shortening crops notes at the new end; expanding leaves empty space after the notes.
 */
export function resizeMidiClipContent(
  clip: MidiClip,
  rawDurationBeats: Beat,
  maxBeat: Beat,
  snap: Beat | null = CLIP_SNAP_BEATS,
): MidiClip {
  const maxDuration = Math.max(MIN_CLIP_DURATION_BEATS, maxBeat - clip.startBeat);
  const minDuration = Math.max(MIN_CLIP_DURATION_BEATS, snap ?? MIN_CLIP_DURATION_BEATS);
  const durationBeats = clampBeat(
    snapClipBeat(rawDurationBeats, snap),
    minDuration,
    maxDuration,
  );
  const clipEnd = clip.startBeat + durationBeats;
  const loop = normalizeMidiClipLoop(clip);
  const sourceNotes = clip.notes.filter(
    (note) =>
      note.startBeat < loop.sourceEndBeat - EPSILON &&
      note.startBeat + note.durationBeats > loop.sourceStartBeat + EPSILON,
  );

  const notes: MidiNote[] = [];
  for (const note of sourceNotes) {
    const clippedStart = Math.max(note.startBeat, clip.startBeat);
    const clippedEnd = Math.min(note.startBeat + note.durationBeats, clipEnd);
    if (clippedEnd - clippedStart <= EPSILON) continue;
    notes.push({
      ...note,
      startBeat: clippedStart,
      durationBeats: clippedEnd - clippedStart,
    });
  }

  if (
    durationBeats === clip.durationBeats &&
    clip.loopLengthBeats == null &&
    clip.loopOffsetBeats == null &&
    notes.length === clip.notes.length &&
    notes.every(
      (note, index) =>
        note.startBeat === clip.notes[index]?.startBeat &&
        note.durationBeats === clip.notes[index]?.durationBeats,
    )
  ) {
    return clip;
  }

  return {
    ...clip,
    durationBeats,
    notes,
    loopOffsetBeats: undefined,
    loopLengthBeats: undefined,
  };
}

export function shiftNotes(notes: readonly MidiNote[], deltaBeats: Beat): MidiNote[] {
  return notes.map((note) => ({
    ...note,
    startBeat: note.startBeat + deltaBeats,
  }));
}

function clipGroupBounds(items: readonly ClipGroupItem[]): {
  minStartBeat: Beat;
  maxEndBeat: Beat;
} {
  let minStartBeat = Infinity;
  let maxEndBeat = -Infinity;
  for (const item of items) {
    minStartBeat = Math.min(minStartBeat, item.clip.startBeat);
    maxEndBeat = Math.max(maxEndBeat, item.clip.startBeat + item.clip.durationBeats);
  }
  return { minStartBeat, maxEndBeat };
}

export function resolveDestinationTrack(
  destinationTracks: readonly DestinationTrackRef[],
  anchorTrackIndex: number,
  trackOffset: number,
  entryKind: "midi" | "audio",
): TrackId | null {
  const destinationIndex = anchorTrackIndex + trackOffset;
  if (destinationIndex < 0 || destinationIndex >= destinationTracks.length) {
    return null;
  }

  const destination = destinationTracks[destinationIndex];
  if (destination.kind !== entryKind) return null;
  return destination.id;
}

function partitionNoteAtBeat(
  note: MidiNote,
  splitBeat: Beat,
): { left?: MidiNote; right?: MidiNote } {
  const noteEnd = note.startBeat + note.durationBeats;

  if (noteEnd <= splitBeat + EPSILON) {
    return { left: note };
  }
  if (note.startBeat >= splitBeat - EPSILON) {
    return { right: note };
  }

  const leftDuration = splitBeat - note.startBeat;
  const rightDuration = noteEnd - splitBeat;
  return {
    left: {
      ...note,
      durationBeats: leftDuration,
    },
    right: {
      ...note,
      startBeat: splitBeat,
      durationBeats: rightDuration,
    },
  };
}

function clampedMoveDelta(
  startBeat: Beat,
  durationBeats: Beat,
  rawDeltaBeats: Beat,
  maxBeat: Beat,
  snap: Beat | null,
): Beat {
  const snappedStart = snapClipBeat(startBeat + rawDeltaBeats, snap);
  const nextStart = clampBeat(snappedStart, 0, Math.max(0, maxBeat - durationBeats));
  return nextStart - startBeat;
}

function clampBeat(value: Beat, min: Beat, max: Beat): Beat {
  return Math.min(max, Math.max(min, value));
}
