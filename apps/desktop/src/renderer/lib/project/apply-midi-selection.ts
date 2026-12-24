import { barBeats } from "@composer/desktop/shared/time-signature";
import {
  findMidiClip,
  findMidiClipById,
} from "./helpers";
import type {
  BarRange,
  ClipId,
  MidiClip,
  Project,
  ProjectPatch,
  Selection,
  TimeSignature,
  TrackId,
} from "./types";

export type MidiClipPatch =
  | { type: "addMidiClip"; trackId: TrackId; clip: MidiClip }
  | { type: "replaceMidiClip"; trackId: TrackId; clipId: ClipId; clip: MidiClip };

/** Last write wins per resulting clip id; drops superseded replace targets. */
export function collectEffectiveMidiClipPatches(
  patches: readonly ProjectPatch[],
): MidiClipPatch[] {
  const byClipId = new Map<ClipId, { patch: MidiClipPatch; order: number }>();
  let order = 0;

  for (const patch of patches) {
    if (patch.type !== "addMidiClip" && patch.type !== "replaceMidiClip") continue;

    if (patch.type === "replaceMidiClip" && patch.clipId !== patch.clip.id) {
      byClipId.delete(patch.clipId);
    }

    byClipId.set(patch.clip.id, { patch, order: order++ });
  }

  return [...byClipId.values()]
    .sort((a, b) => a.order - b.order)
    .map((entry) => entry.patch);
}

export function midiClipBarRange(
  clip: MidiClip,
  timeSignature: TimeSignature,
): BarRange {
  const beatsPerBar = barBeats(timeSignature);
  const startBar = Math.floor(clip.startBeat / beatsPerBar);
  const endBar = Math.ceil((clip.startBeat + clip.durationBeats) / beatsPerBar);
  return { startBar, endBar };
}

export function unionBarRanges(ranges: readonly BarRange[]): BarRange | null {
  if (ranges.length === 0) return null;
  return {
    startBar: Math.min(...ranges.map((range) => range.startBar)),
    endBar: Math.max(...ranges.map((range) => range.endBar)),
  };
}

export function barRangeContains(outer: BarRange, inner: BarRange): boolean {
  return outer.startBar <= inner.startBar && outer.endBar >= inner.endBar;
}

/** Keeps a wider pre-Apply bar range when it fully contains the generated MIDI union. */
export function resolvePostApplyBarRange(
  existingBarRange: BarRange | null,
  generatedUnion: BarRange | null,
): BarRange | null {
  if (!generatedUnion) return existingBarRange;
  if (existingBarRange && barRangeContains(existingBarRange, generatedUnion)) {
    return existingBarRange;
  }
  return generatedUnion;
}

export function midiClipOverlapsBarRange(
  clip: MidiClip,
  barRange: BarRange,
  timeSignature: TimeSignature,
): boolean {
  const clipRange = midiClipBarRange(clip, timeSignature);
  return clipRange.startBar < barRange.endBar && clipRange.endBar > barRange.startBar;
}

export type AffectedMidiClip = {
  clipId: ClipId;
  trackId: TrackId;
  name: string;
  patch: "add" | "replace";
  barRange: BarRange;
  noteCount: number;
};

/** Max clips returned in generation tool `affectedClips` (drop pack has at most 3). */
export const MAX_AFFECTED_MIDI_CLIPS = 3;

/**
 * Derives post-Apply selection from the active take's applied MIDI patches.
 * Intentionally focuses generated MIDI clips/tracks (not audio layers from the
 * same preview). Preserves a wider pre-Apply bar range when it fully contains
 * the generated MIDI union.
 */
export function derivePostApplyMidiSelection(
  existingSelection: Selection,
  patches: readonly ProjectPatch[],
  project: Project,
): Selection {
  const midiPatches = collectEffectiveMidiClipPatches(patches);
  if (midiPatches.length === 0) {
    return existingSelection;
  }

  const clipIds: ClipId[] = [];
  const trackIds = new Set<TrackId>();
  const barRanges: BarRange[] = [];

  for (const patch of midiPatches) {
    const clip =
      findMidiClip(project, patch.trackId, patch.clip.id) ??
      findMidiClipById(project, patch.clip.id)?.clip;
    if (!clip) continue;
    const trackId =
      findMidiClipById(project, clip.id)?.trackId ?? patch.trackId;
    if (trackId !== patch.trackId) continue;

    clipIds.push(clip.id);
    trackIds.add(trackId);
    barRanges.push(midiClipBarRange(clip, project.timeSignature));
  }

  if (clipIds.length === 0) {
    return existingSelection;
  }

  const generatedUnion = unionBarRanges(barRanges);

  return {
    trackIds: [...trackIds],
    clipIds,
    noteIds: [],
    barRange: resolvePostApplyBarRange(existingSelection.barRange, generatedUnion),
  };
}

export function buildAffectedMidiClips(
  patches: readonly ProjectPatch[],
  project: Project,
): AffectedMidiClip[] {
  const clips: AffectedMidiClip[] = [];

  for (const patch of collectEffectiveMidiClipPatches(patches)) {
    const clip =
      findMidiClip(project, patch.trackId, patch.clip.id) ??
      findMidiClipById(project, patch.clip.id)?.clip;
    if (!clip) continue;
    const trackId =
      findMidiClipById(project, clip.id)?.trackId ?? patch.trackId;
    if (trackId !== patch.trackId) continue;

    clips.push({
      clipId: clip.id,
      trackId,
      name: clip.name,
      patch: patch.type === "addMidiClip" ? "add" : "replace",
      barRange: midiClipBarRange(clip, project.timeSignature),
      noteCount: clip.notes.length,
    });
  }

  return clips.slice(0, MAX_AFFECTED_MIDI_CLIPS);
}

export type FollowUpScope = {
  clipIds: ClipId[];
  trackIds: TrackId[];
  barRange: BarRange;
  note: string;
};

export function buildFollowUpScope(
  affectedClips: readonly AffectedMidiClip[],
): FollowUpScope | undefined {
  if (affectedClips.length === 0) return undefined;

  const barRange = unionBarRanges(affectedClips.map((clip) => clip.barRange));
  if (!barRange) return undefined;

  return {
    clipIds: affectedClips.map((clip) => clip.clipId),
    trackIds: [...new Set(affectedClips.map((clip) => clip.trackId))],
    barRange,
    note:
      "followUpScope clipIds are preview-only until Apply. After the user Applies, call editNotes on the committed selection or explicit clipId—no need to re-brief context.",
  };
}
