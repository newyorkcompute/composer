import type { EditNotesOp } from "../../../shared/agent-tools";
import {
  applyMoveEdit,
  applyResizeEndEdit,
  clampMoveDelta,
  clipBoundsFromClip,
  deleteSelectedNotes,
  isNoOpNoteEdit,
  quantizeSelectedNotes,
  scaleSelectedNotesVelocity,
  setSelectedNotesVelocity,
  type ClipBounds,
} from "@/lib/editor/piano-roll-note-edit";
import { PIANO_SNAP_BEATS } from "@/lib/editor/piano-roll";
import {
  barRangeToBeatRange,
  findMidiClipById,
  isPreviewOnlyClip,
  resolveProject,
  sourceNoteIdsOverlappingRange,
  type BarRange,
  type Beat,
  type ClipId,
  type MidiClip,
  type MidiNote,
  type NoteId,
  type Project,
  type ProjectPatch,
  type ProjectStore,
  type TrackId,
} from "@/lib/project";

export type { EditNotesOp };

export type ResolveTargetMidiClipResult =
  | { ok: true; trackId: TrackId; clip: MidiClip }
  | { ok: false; error: string };

export type BuildEditNotesResult =
  | {
      ok: true;
      trackId: TrackId;
      clipId: ClipId;
      patches: ProjectPatch[];
      editedNoteCount: number;
      summary: string;
      barRange: BarRange | null;
    }
  | { ok: false; error: string };

type BeatRange = { startBeat: Beat; endBeat: Beat };

export function resolveTargetMidiClip(
  project: Project,
  store: ProjectStore,
  clipId?: string,
): ResolveTargetMidiClipResult {
  let resolvedId = clipId;
  if (!resolvedId) {
    const selected = project.selection.clipIds;
    if (selected.length === 0) {
      return {
        ok: false,
        error: "No MIDI clip selected. Pass clipId or select a single MIDI clip.",
      };
    }
    if (selected.length > 1) {
      return {
        ok: false,
        error: "Multiple clips selected. Pass clipId for the MIDI clip to edit.",
      };
    }
    resolvedId = selected[0];
  }

  const found = findMidiClipById(project, resolvedId as ClipId);
  if (!found) {
    return {
      ok: false,
      error: clipId
        ? `MIDI clip not found: ${clipId}`
        : "Selected clip is not a MIDI clip. Pass a MIDI clipId.",
    };
  }

  const { trackId, clip } = found;
  if (clip.locked) {
    return { ok: false, error: `Clip "${clip.name}" is locked.` };
  }
  if (isPreviewOnlyClip(store, trackId, clip.id)) {
    return {
      ok: false,
      error:
        "Cannot edit notes on a preview-only clip. Apply or reject the preview first.",
    };
  }

  return { ok: true, trackId, clip };
}

/**
 * Resolve which persisted source notes to edit.
 * Priority:
 * 1. Explicit tool `noteIds`
 * 2. Tool-provided bar/pitch scope (ignores incidental piano-roll selection)
 * 3. Piano-roll `selectionNoteIds`
 * 4. Timeline `selectionBeatRange`
 * Bar ranges on looped clips map overlapping loop occurrences back to source note IDs.
 * Never silently targets the entire clip without a filter.
 */
export function resolveEditNoteTargets(
  clip: MidiClip,
  filter: {
    noteIds?: readonly string[];
    selectionNoteIds?: readonly string[];
    explicitBeatRange?: BeatRange | null;
    selectionBeatRange?: BeatRange | null;
    pitchMin?: number;
    pitchMax?: number;
  },
): { ok: true; noteIds: NoteId[] } | { ok: false; error: string } {
  const notes = clip.notes;
  const clipNoteIds = new Set(notes.map((note) => note.id));
  const explicitIds = (filter.noteIds ?? []).filter((id) => id.length > 0);
  const selectionIds = (filter.selectionNoteIds ?? []).filter((id) =>
    clipNoteIds.has(id),
  );
  const hasPitchFilter =
    filter.pitchMin !== undefined || filter.pitchMax !== undefined;
  const hasToolScope =
    filter.explicitBeatRange != null || hasPitchFilter;

  // Tool bar/pitch scope wins over leftover piano-roll selection so
  // "make bar 9 quieter" edits the bar, not only the selected note.
  const idFilter =
    explicitIds.length > 0
      ? new Set(explicitIds)
      : !hasToolScope && selectionIds.length > 0
        ? new Set(selectionIds)
        : null;

  const beatRange =
    filter.explicitBeatRange ??
    (idFilter ? null : (filter.selectionBeatRange ?? null));

  if (!idFilter && !beatRange && !hasPitchFilter) {
    return {
      ok: false,
      error:
        "No note targets. Pass noteIds, select notes in the piano roll, or provide a barRange / pitch filter.",
    };
  }

  let candidates = idFilter
    ? notes.filter((note) => idFilter.has(note.id))
    : [...notes];

  if (beatRange) {
    const overlappingIds = new Set(
      sourceNoteIdsOverlappingRange(clip, beatRange.startBeat, beatRange.endBeat),
    );
    candidates = candidates.filter((note) => overlappingIds.has(note.id));
  }

  if (hasPitchFilter) {
    const min = filter.pitchMin ?? 0;
    const max = filter.pitchMax ?? 127;
    candidates = candidates.filter(
      (note) => note.pitch >= min && note.pitch <= max,
    );
  }

  if (candidates.length === 0) {
    return {
      ok: false,
      error: "No notes matched the given filters (noteIds / bar range / pitch).",
    };
  }

  return { ok: true, noteIds: candidates.map((note) => note.id) };
}

export function applyEditNotesOps(
  notes: readonly MidiNote[],
  targetIds: readonly string[],
  ops: readonly EditNotesOp[],
  bounds: ClipBounds,
): MidiNote[] {
  let next = [...notes];
  const selected = new Set(targetIds);

  for (const op of ops) {
    switch (op.type) {
      case "delete":
        next = deleteSelectedNotes(next, targetIds);
        break;
      case "setVelocity":
        next = setSelectedNotesVelocity(next, targetIds, op.velocity);
        break;
      case "scaleVelocity":
        next = scaleSelectedNotesVelocity(next, targetIds, op.factor);
        break;
      case "transpose": {
        const delta = clampMoveDelta(
          next,
          targetIds,
          0,
          op.semitones,
          bounds,
          null,
        );
        next = applyMoveEdit(next, targetIds, {
          beatDelta: 0,
          pitchDelta: delta.pitchDelta,
        });
        break;
      }
      case "quantize":
        next = quantizeSelectedNotes(
          next,
          targetIds,
          op.snapBeats ?? PIANO_SNAP_BEATS,
          bounds,
        );
        break;
      case "shorten":
        next = next.map((note) =>
          selected.has(note.id)
            ? applyResizeEndEdit(note, op.endBeat, bounds, null)
            : note,
        );
        break;
    }
  }

  return next;
}

function summarizeOps(
  ops: readonly EditNotesOp[],
  editedNoteCount: number,
): string {
  const parts = ops.map((op) => {
    switch (op.type) {
      case "delete":
        return "delete";
      case "setVelocity":
        return `set velocity to ${op.velocity}`;
      case "scaleVelocity":
        return `scale velocity ×${op.factor}`;
      case "transpose":
        return `transpose ${op.semitones > 0 ? "+" : ""}${op.semitones}`;
      case "quantize":
        return `quantize${op.snapBeats != null ? ` (${op.snapBeats} beats)` : ""}`;
      case "shorten":
        return `shorten to beat ${op.endBeat}`;
    }
  });
  return `${parts.join(", ")} on ${editedNoteCount} note${editedNoteCount === 1 ? "" : "s"}`;
}

function toBeatRange(
  barRange: BarRange | null | undefined,
  project: Project,
): BeatRange | null {
  if (!barRange) return null;
  return barRangeToBeatRange(
    barRange.startBar,
    barRange.endBar,
    project.timeSignature,
  );
}

export function buildEditNotesResult(input: {
  store: ProjectStore;
  clipId?: string;
  barRange?: BarRange | null;
  noteIds?: readonly string[];
  pitchMin?: number;
  pitchMax?: number;
  ops: readonly EditNotesOp[];
}): BuildEditNotesResult {
  if (input.ops.length === 0) {
    return { ok: false, error: "At least one note operation is required." };
  }

  const project = resolveProject(input.store);
  const resolved = resolveTargetMidiClip(project, input.store, input.clipId);
  if (!resolved.ok) return resolved;

  const { trackId, clip } = resolved;
  const explicitBarRange = input.barRange ?? null;
  const hasToolScope =
    explicitBarRange != null ||
    input.pitchMin !== undefined ||
    input.pitchMax !== undefined;
  const targets = resolveEditNoteTargets(clip, {
    noteIds: input.noteIds,
    selectionNoteIds: project.selection.noteIds,
    explicitBeatRange: toBeatRange(explicitBarRange, project),
    selectionBeatRange: toBeatRange(project.selection.barRange, project),
    pitchMin: input.pitchMin,
    pitchMax: input.pitchMax,
  });
  if (!targets.ok) return targets;

  const nextNotes = applyEditNotesOps(
    clip.notes,
    targets.noteIds,
    input.ops,
    clipBoundsFromClip(clip),
  );

  if (isNoOpNoteEdit(clip.notes, nextNotes)) {
    return {
      ok: false,
      error: "Note edit would not change any notes (already at target values).",
    };
  }

  const targetedByExplicitNoteIds = (input.noteIds?.length ?? 0) > 0;
  const targetedBySelectionNotes =
    !hasToolScope &&
    !targetedByExplicitNoteIds &&
    project.selection.noteIds.some((id) =>
      clip.notes.some((note) => note.id === id),
    );
  const reportedBarRange =
    explicitBarRange ??
    (targetedByExplicitNoteIds || targetedBySelectionNotes
      ? null
      : project.selection.barRange);

  return {
    ok: true,
    trackId,
    clipId: clip.id,
    patches: [
      {
        type: "setMidiClipNotes",
        trackId,
        clipId: clip.id,
        notes: nextNotes,
      },
    ],
    editedNoteCount: targets.noteIds.length,
    summary: summarizeOps(input.ops, targets.noteIds.length),
    barRange: reportedBarRange,
  };
}
