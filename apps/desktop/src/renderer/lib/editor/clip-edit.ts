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
  type ProjectPatch,
  type TrackId,
} from "@/lib/project";
import type { AudioClipAlignment } from "@composer/desktop/shared/audio-clip-alignment";
import { createClipId, createNoteId } from "@/lib/project/helpers";
import { splitClipEnvelopeAtBeat } from "@/lib/audio/clip-envelope";
import { snapBeatsForMode, type SnapMode } from "./snap-grid";

export { snapBeatsForMode, type SnapMode } from "./snap-grid";

export const CLIP_SNAP_BEATS = 0.25;
export const MIN_CLIP_VISUAL_WIDTH_PX = 24;

export interface MiniMidiNoteRect {
  id: string;
  leftPercent: number;
  widthPercent: number;
  topPercent: number;
  heightPercent: number;
  isRepeat: boolean;
}

export interface BeatInterval {
  startBeat: Beat;
  endBeat: Beat;
}

export interface TrackIndexInterval {
  startIndex: number;
  endIndex: number;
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

export interface ClipClipboardMidiNoteEntry {
  beatOffset: Beat;
  pitch: number;
  durationBeats: Beat;
  velocity: number;
}

export interface ClipClipboardMidiEntry {
  kind: "midi";
  trackOffset: number;
  beatOffset: Beat;
  name: string;
  durationBeats: Beat;
  loopOffsetBeats?: Beat;
  loopLengthBeats?: Beat;
  locked: boolean;
  notes: readonly ClipClipboardMidiNoteEntry[];
  take?: MidiClip["take"];
  otherTakes?: MidiClip["otherTakes"];
}

export interface ClipClipboardAudioEntry {
  kind: "audio";
  trackOffset: number;
  beatOffset: Beat;
  name: string;
  durationBeats: Beat;
  loopLengthBeats?: Beat;
  assetPath: string;
  sourceOffsetBeats: Beat;
  reversedFromBeats?: Beat;
  pitchSemitones?: number;
  gain: number;
  fadeInBeats: Beat;
  fadeOutBeats: Beat;
  fadeInOffsetBeats: Beat;
  fadeOutOffsetBeats: Beat;
  fadeOutAnchorBeats: Beat;
  locked: boolean;
  alignment?: AudioClip["alignment"];
  generationMetadata?: AudioClip["generationMetadata"];
  take?: AudioClip["take"];
  otherTakes?: AudioClip["otherTakes"];
}

export type ClipClipboardEntry = ClipClipboardMidiEntry | ClipClipboardAudioEntry;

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

const MIN_CLIP_DURATION_BEATS = 0.001;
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

function previewAlignmentFingerprint(
  alignment: AudioClipAlignment | undefined,
): string {
  if (!alignment) return "";
  return JSON.stringify(alignment);
}

export function movePreviewFingerprint(
  previews: ReadonlyMap<
    ClipId,
    {
      clip: Pick<MidiClip | AudioClip, "startBeat" | "durationBeats"> &
        Partial<Pick<MidiClip | AudioClip, "trackId">> &
        Partial<
          Pick<
            MidiClip,
            "loopOffsetBeats" | "loopLengthBeats"
          >
        > &
        Partial<
          Pick<
            AudioClip,
            | "sourceOffsetBeats"
            | "gain"
            | "fadeInBeats"
            | "fadeOutBeats"
            | "fadeInOffsetBeats"
            | "fadeOutOffsetBeats"
            | "fadeOutAnchorBeats"
            | "alignment"
          >
        >;
    }
  >,
): string {
  return [...previews.entries()]
    .sort(([leftId], [rightId]) => leftId.localeCompare(rightId))
    .map(([clipId, entry]) => {
      const clip = entry.clip;
      return `${clipId}:${clip.trackId}:${clip.startBeat}:${clip.durationBeats}:${clip.loopOffsetBeats}:${clip.loopLengthBeats}:${clip.sourceOffsetBeats}:${clip.gain}:${clip.fadeInBeats}:${clip.fadeOutBeats}:${clip.fadeInOffsetBeats}:${clip.fadeOutOffsetBeats}:${clip.fadeOutAnchorBeats}:${previewAlignmentFingerprint(clip.alignment)}`;
    })
    .join("|");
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
  const delta = clampedGroupMoveDelta(bounds, rawDeltaBeats, maxBeat, snap);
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

export function normalizeTrackIndexInterval(
  startIndex: number,
  endIndex: number,
): TrackIndexInterval {
  return {
    startIndex: Math.min(startIndex, endIndex),
    endIndex: Math.max(startIndex, endIndex),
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

export function trackIndexInInterval(
  trackIndex: number,
  trackInterval: TrackIndexInterval,
): boolean {
  return trackIndex >= trackInterval.startIndex && trackIndex <= trackInterval.endIndex;
}

export function getClipsInMarquee(
  items: readonly ClipGroupItem[],
  beatInterval: BeatInterval,
  trackInterval: TrackIndexInterval,
): ClipGroupItem[] {
  return items.filter(
    (item) =>
      trackIndexInInterval(item.trackIndex, trackInterval) &&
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

    if (item.kind === "midi") {
      const clip = item.clip as MidiClip;
      return {
        kind: "midi",
        trackOffset,
        beatOffset,
        name: clip.name,
        durationBeats: clip.durationBeats,
        loopOffsetBeats: clip.loopOffsetBeats,
        loopLengthBeats: clip.loopLengthBeats,
        locked: clip.locked,
        notes: clip.notes.map((note) => ({
          beatOffset: note.startBeat - clip.startBeat,
          pitch: note.pitch,
          durationBeats: note.durationBeats,
          velocity: note.velocity,
        })),
        take: clip.take,
        otherTakes: clip.otherTakes,
      };
    }

    const clip = item.clip as AudioClip;
    return {
      kind: "audio",
      trackOffset,
      beatOffset,
      name: clip.name,
      durationBeats: clip.durationBeats,
      loopLengthBeats: clip.loopLengthBeats,
      assetPath: clip.assetPath,
      sourceOffsetBeats: clip.sourceOffsetBeats,
      reversedFromBeats: clip.reversedFromBeats,
      pitchSemitones: clip.pitchSemitones,
      gain: clip.gain,
      fadeInBeats: clip.fadeInBeats,
      fadeOutBeats: clip.fadeOutBeats,
      fadeInOffsetBeats: clip.fadeInOffsetBeats,
      fadeOutOffsetBeats: clip.fadeOutOffsetBeats,
      fadeOutAnchorBeats: clip.fadeOutAnchorBeats,
      locked: clip.locked,
      alignment: clip.alignment,
      generationMetadata: clip.generationMetadata,
      take: clip.take,
      otherTakes: clip.otherTakes,
    };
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

  for (const entry of input.clipboard.entries) {
    const destinationTrackId = resolveDestinationTrack(
      input.destinationTracks,
      input.anchorTrackIndex,
      entry.trackOffset,
      entry.kind,
    );
    if (!destinationTrackId) return null;

    const startBeat = input.anchorBeat + entry.beatOffset;
    const endBeat = startBeat + entry.durationBeats;
    if (startBeat < 0 || endBeat > input.maxBeat + EPSILON) {
      return null;
    }
  }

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

    if (entry.kind === "midi") {
      const clip: MidiClip = {
        id: clipId,
        trackId: destinationTrackId,
        name: entry.name,
        startBeat,
        durationBeats: entry.durationBeats,
        loopOffsetBeats: entry.loopOffsetBeats,
        loopLengthBeats: entry.loopLengthBeats,
        locked: entry.locked,
        notes: entry.notes.map((note) => ({
          id: nextNoteId(),
          pitch: note.pitch,
          startBeat: startBeat + note.beatOffset,
          durationBeats: note.durationBeats,
          velocity: note.velocity,
        })),
        take: entry.take,
        otherTakes: withNewTakeNoteIds(entry.otherTakes, nextNoteId),
      };
      patches.push({ type: "addMidiClip", trackId: destinationTrackId, clip });
      continue;
    }

    const clip: AudioClip = {
      id: clipId,
      trackId: destinationTrackId,
      name: entry.name,
      startBeat,
      durationBeats: entry.durationBeats,
      loopLengthBeats: entry.loopLengthBeats,
      assetPath: entry.assetPath,
      sourceOffsetBeats: entry.sourceOffsetBeats,
      reversedFromBeats: entry.reversedFromBeats,
      pitchSemitones: entry.pitchSemitones,
      gain: entry.gain,
      fadeInBeats: entry.fadeInBeats,
      fadeOutBeats: entry.fadeOutBeats,
      fadeInOffsetBeats: entry.fadeInOffsetBeats,
      fadeOutOffsetBeats: entry.fadeOutOffsetBeats,
      fadeOutAnchorBeats: entry.fadeOutAnchorBeats,
      locked: entry.locked,
      alignment: entry.alignment,
      generationMetadata: entry.generationMetadata,
      take: entry.take,
      otherTakes: entry.otherTakes,
    };
    patches.push({ type: "addAudioClip", trackId: destinationTrackId, clip });
  }

  if (patches.length === 0) return null;
  return { patches, newClipIds };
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
    const endBeat = startBeat + entry.durationBeats;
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

export function clampAudioClipFades<
  T extends {
    durationBeats: Beat;
    fadeInBeats: Beat;
    fadeOutBeats: Beat;
    fadeInOffsetBeats: Beat;
    fadeOutOffsetBeats: Beat;
    fadeOutAnchorBeats: Beat;
  },
>(clip: T): T {
  const fadeIn = Math.max(0, clip.fadeInBeats ?? 0);
  const fadeInOffset = Math.max(0, clip.fadeInOffsetBeats ?? 0);
  const fadeOut = Math.max(0, clip.fadeOutBeats ?? 0);
  const fadeOutOffset = Math.max(0, clip.fadeOutOffsetBeats ?? 0);
  const fadeOutAnchor = Math.max(
    0,
    Math.min(clip.fadeOutAnchorBeats ?? 0, clip.durationBeats),
  );
  return {
    ...clip,
    fadeInBeats: fadeIn,
    fadeOutBeats: fadeOut,
    fadeInOffsetBeats: fadeInOffset,
    fadeOutOffsetBeats: fadeOutOffset,
    fadeOutAnchorBeats: fadeOutAnchor,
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

  const left = clampAudioClipFades({
    ...clip,
    durationBeats: leftDuration,
    loopLengthBeats: leftLoopLength,
    fadeInBeats: envelope.left.fadeInBeats ?? 0,
    fadeOutBeats: envelope.left.fadeOutBeats ?? 0,
    fadeInOffsetBeats: envelope.left.fadeInOffsetBeats ?? 0,
    fadeOutOffsetBeats: envelope.left.fadeOutOffsetBeats ?? 0,
    fadeOutAnchorBeats: envelope.left.fadeOutAnchorBeats ?? 0,
  });

  if (loopLength == null) {
    return {
      left,
      right: clampAudioClipFades({
        ...clip,
        id: createId(),
        startBeat: splitBeat,
        durationBeats: rightDuration,
        loopLengthBeats: undefined,
        sourceOffsetBeats: clip.sourceOffsetBeats + splitOffset,
        fadeInBeats: envelope.right.fadeInBeats ?? 0,
        fadeOutBeats: envelope.right.fadeOutBeats ?? 0,
        fadeInOffsetBeats: envelope.right.fadeInOffsetBeats ?? 0,
        fadeOutOffsetBeats: envelope.right.fadeOutOffsetBeats ?? 0,
        fadeOutAnchorBeats: envelope.right.fadeOutAnchorBeats ?? 0,
      }),
    };
  }

  const splitPhase = splitOffset % loopLength;
  const onLoopBoundary =
    splitPhase < MIN_CLIP_DURATION_BEATS ||
    loopLength - splitPhase < MIN_CLIP_DURATION_BEATS;

  if (onLoopBoundary) {
    return {
      left,
      right: clampAudioClipFades({
        ...clip,
        id: createId(),
        startBeat: splitBeat,
        durationBeats: rightDuration,
        loopLengthBeats:
          rightDuration > loopLength + EPSILON ? loopLength : undefined,
        sourceOffsetBeats: clip.sourceOffsetBeats,
        fadeInBeats: envelope.right.fadeInBeats ?? 0,
        fadeOutBeats: envelope.right.fadeOutBeats ?? 0,
        fadeInOffsetBeats: envelope.right.fadeInOffsetBeats ?? 0,
        fadeOutOffsetBeats: envelope.right.fadeOutOffsetBeats ?? 0,
        fadeOutAnchorBeats: envelope.right.fadeOutAnchorBeats ?? 0,
      }),
    };
  }

  const remainingInCycle = loopLength - splitPhase;
  const trailingDuration = rightDuration - remainingInCycle;
  if (trailingDuration < MIN_CLIP_DURATION_BEATS) {
    return {
      left,
      right: clampAudioClipFades({
        ...clip,
        id: createId(),
        startBeat: splitBeat,
        durationBeats: rightDuration,
        loopLengthBeats: undefined,
        sourceOffsetBeats: clip.sourceOffsetBeats + splitPhase,
        fadeInBeats: envelope.right.fadeInBeats ?? 0,
        fadeOutBeats: envelope.right.fadeOutBeats ?? 0,
        fadeInOffsetBeats: envelope.right.fadeInOffsetBeats ?? 0,
        fadeOutOffsetBeats: envelope.right.fadeOutOffsetBeats ?? 0,
        fadeOutAnchorBeats: envelope.right.fadeOutAnchorBeats ?? 0,
      }),
    };
  }

  const rightEnvelope = splitClipEnvelopeAtBeat(
    {
      durationBeats: rightDuration,
      fadeInBeats: envelope.right.fadeInBeats ?? 0,
      fadeOutBeats: envelope.right.fadeOutBeats ?? 0,
      fadeInOffsetBeats: envelope.right.fadeInOffsetBeats ?? 0,
      fadeOutOffsetBeats: envelope.right.fadeOutOffsetBeats ?? 0,
      fadeOutAnchorBeats: envelope.right.fadeOutAnchorBeats ?? 0,
    },
    remainingInCycle,
  );
  if (!rightEnvelope) return null;

  return {
    left,
    right: clampAudioClipFades({
      ...clip,
      id: createId(),
      startBeat: splitBeat,
      durationBeats: remainingInCycle,
      loopLengthBeats: undefined,
      sourceOffsetBeats: clip.sourceOffsetBeats + splitPhase,
      fadeInBeats: rightEnvelope.left.fadeInBeats ?? 0,
      fadeOutBeats: rightEnvelope.left.fadeOutBeats ?? 0,
      fadeInOffsetBeats: rightEnvelope.left.fadeInOffsetBeats ?? 0,
      fadeOutOffsetBeats: rightEnvelope.left.fadeOutOffsetBeats ?? 0,
      fadeOutAnchorBeats: rightEnvelope.left.fadeOutAnchorBeats ?? 0,
    }),
    trailing: clampAudioClipFades({
      ...clip,
      id: createId(),
      startBeat: splitBeat + remainingInCycle,
      durationBeats: trailingDuration,
      loopLengthBeats:
        trailingDuration > loopLength + EPSILON ? loopLength : undefined,
      sourceOffsetBeats: clip.sourceOffsetBeats,
      fadeInBeats: rightEnvelope.right.fadeInBeats ?? 0,
      fadeOutBeats: rightEnvelope.right.fadeOutBeats ?? 0,
      fadeInOffsetBeats: rightEnvelope.right.fadeInOffsetBeats ?? 0,
      fadeOutOffsetBeats: rightEnvelope.right.fadeOutOffsetBeats ?? 0,
      fadeOutAnchorBeats: rightEnvelope.right.fadeOutAnchorBeats ?? 0,
    }),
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

const midiClipMiniNoteRectsCache = new WeakMap<
  MidiClip,
  readonly MiniMidiNoteRect[]
>();

export function getMidiClipMiniNoteRects(clip: MidiClip): readonly MiniMidiNoteRect[] {
  const cached = midiClipMiniNoteRectsCache.get(clip);
  if (cached) return cached;

  const rects = midiClipMiniNoteRects(clip);
  midiClipMiniNoteRectsCache.set(clip, rects);
  return rects;
}

export function midiClipMiniNoteRects(clip: MidiClip): MiniMidiNoteRect[] {
  const notes = expandedMidiClipNotes(clip);
  if (notes.length === 0 || clip.durationBeats <= 0) return [];

  const minPitch = Math.min(...notes.map((note) => note.pitch));
  const maxPitch = Math.max(...notes.map((note) => note.pitch));
  const pitchSpan = maxPitch - minPitch;
  const sourceIds = new Set(clip.notes.map((note) => note.id));
  const topPad = 8;
  const bottomPad = 4;
  const usable = 100 - topPad - bottomPad;
  const heightPercent =
    pitchSpan === 0
      ? 14
      : Math.max(5, Math.min(12, usable / (pitchSpan + 1)));

  return notes.map((note) => {
    const relativeStart = note.startBeat - clip.startBeat;
    const relativeEnd = relativeStart + note.durationBeats;
    const left = clampBeat(relativeStart / clip.durationBeats, 0, 1);
    const right = clampBeat(relativeEnd / clip.durationBeats, 0, 1);
    const topPercent =
      pitchSpan === 0
        ? topPad + (usable - heightPercent) * 0.5
        : topPad + ((maxPitch - note.pitch) / pitchSpan) * (usable - heightPercent);
    return {
      id: note.id,
      leftPercent: left * 100,
      widthPercent: Math.max(1.8, (right - left) * 100),
      topPercent,
      heightPercent,
      isRepeat: !sourceIds.has(note.id),
    };
  });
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

function clampedGroupMoveDelta(
  bounds: { minStartBeat: Beat; maxEndBeat: Beat },
  rawDeltaBeats: Beat,
  maxBeat: Beat,
  snap: Beat | null,
): Beat {
  const rawNextStart = bounds.minStartBeat + rawDeltaBeats;
  const snappedStart =
    snap === null ? rawNextStart : snapClipBeat(rawNextStart, snap);
  const groupDuration = bounds.maxEndBeat - bounds.minStartBeat;
  const nextStart = clampBeat(snappedStart, 0, Math.max(0, maxBeat - groupDuration));
  return nextStart - bounds.minStartBeat;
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
  const rawNext = startBeat + rawDeltaBeats;
  const snappedStart = snap === null ? rawNext : snapClipBeat(rawNext, snap);
  const nextStart = clampBeat(snappedStart, 0, Math.max(0, maxBeat - durationBeats));
  return nextStart - startBeat;
}

function clampBeat(value: Beat, min: Beat, max: Beat): Beat {
  return Math.min(max, Math.max(min, value));
}
