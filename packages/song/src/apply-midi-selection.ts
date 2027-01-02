import { barBeats } from "./time-signature";
import { existingSelection } from "./existing-selection";
import {
  findMidiClip,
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
  const byClipId = new Map<ClipId, MidiClipPatch>();

  for (const patch of patches) {
    if (patch.type !== "addMidiClip" && patch.type !== "replaceMidiClip") continue;

    if (patch.type === "replaceMidiClip") byClipId.delete(patch.clipId);
    // Deleted first, so that the last write also comes last.
    byClipId.delete(patch.clip.id);
    byClipId.set(patch.clip.id, patch);
  }

  return [...byClipId.values()];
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
 * What stays selected after the chat's patches. A clip that takes the place of a selected one is
 * selected instead, and what is gone no longer is. New parts are never selected, because the
 * next message would then be only about them.
 */
export function selectionAfterReplacingClips(
  selection: Selection,
  patches: readonly ProjectPatch[],
  project: Project,
): Selection {
  let { clipIds } = selection;
  for (const patch of patches) {
    if (patch.type !== "replaceMidiClip") continue;
    clipIds = clipIds.map((id) => (id === patch.clipId ? patch.clip.id : id));
  }
  const moved = clipIds.every((id, index) => id === selection.clipIds[index])
    ? selection
    : { ...selection, clipIds };
  return existingSelection({ selection: moved, tracks: project.tracks });
}

export function buildAffectedMidiClips(
  patches: readonly ProjectPatch[],
  project: Project,
): AffectedMidiClip[] {
  const clips: AffectedMidiClip[] = [];

  for (const patch of collectEffectiveMidiClipPatches(patches)) {
    const clip = findMidiClip(project, patch.trackId, patch.clip.id);
    if (!clip) continue;

    clips.push({
      clipId: clip.id,
      trackId: patch.trackId,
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
      "To refine these clips, call editNotes with their clipId, now or in a later message.",
  };
}
