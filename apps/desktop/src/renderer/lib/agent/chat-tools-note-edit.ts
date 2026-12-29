import type { EditNotesOp } from "@composer/assistant/agent-tools";
import {
  applyMoveEdit,
  applyResizeEndEdit,
  clampMoveDelta,
  clipBoundsFromClip,
  deleteSelectedNotes,
  editSelectedChords,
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
  midiClipOverlapsBarRange,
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
} from "@composer/song";
import { MAX_NOTES_PER_CLIP } from "@composer/song/project-file";

const MAX_CLIP_CANDIDATES = 3;

type MidiClipCandidate = { clipId: ClipId; trackId: TrackId; name: string };

function formatClipCandidates(candidates: readonly MidiClipCandidate[]): string {
  const bounded = candidates.slice(0, MAX_CLIP_CANDIDATES);
  const list = bounded
    .map(
      (candidate) =>
        `{clipId: "${candidate.clipId}", trackId: "${candidate.trackId}", name: "${candidate.name}"}`,
    )
    .join(", ");
  const suffix =
    candidates.length > MAX_CLIP_CANDIDATES
      ? ` (+${candidates.length - MAX_CLIP_CANDIDATES} more)`
      : "";
  return `${list}${suffix}`;
}

function validateEditableMidiClip(
  trackId: TrackId,
  clip: MidiClip,
): ResolveTargetMidiClipResult {
  if (clip.locked) {
    return { ok: false, error: `Clip "${clip.name}" is locked.` };
  }
  return { ok: true, trackId, clip };
}

function listMidiClips(
  project: Project,
  trackId?: string,
): MidiClipCandidate[] {
  const candidates: MidiClipCandidate[] = [];
  for (const track of project.tracks) {
    if (track.kind !== "midi") continue;
    if (trackId && track.id !== trackId) continue;
    for (const clip of track.clips) {
      if (clip.locked) continue;
      candidates.push({ clipId: clip.id, trackId: track.id, name: clip.name });
    }
  }
  return candidates;
}

export function resolveTargetMidiClip(
  project: Project,
  clipId?: string,
  trackId?: string,
  barRange?: BarRange | null,
): ResolveTargetMidiClipResult {
  if (clipId) {
    const found = findMidiClipById(project, clipId as ClipId);
    if (!found) {
      return { ok: false, error: `MIDI clip not found: ${clipId}` };
    }
    if (trackId && found.trackId !== trackId) {
      return {
        ok: false,
        error: `Clip "${clipId}" is not on track "${trackId}".`,
      };
    }
    return validateEditableMidiClip(found.trackId, found.clip);
  }

  const validFromSelection: MidiClipCandidate[] = [];
  const lockedFromSelection: MidiClipCandidate[] = [];

  for (const selectedId of project.selection.clipIds) {
    const found = findMidiClipById(project, selectedId);
    if (!found) continue;
    if (trackId && found.trackId !== trackId) continue;
    const clip = found.clip;
    if (clip.locked) {
      lockedFromSelection.push({
        clipId: clip.id,
        trackId: found.trackId,
        name: clip.name,
      });
      continue;
    }
    validFromSelection.push({
      clipId: clip.id,
      trackId: found.trackId,
      name: clip.name,
    });
  }

  if (validFromSelection.length === 1) {
    const found = findMidiClipById(project, validFromSelection[0].clipId)!;
    return { ok: true, trackId: found.trackId, clip: found.clip };
  }

  if (validFromSelection.length > 1) {
    return {
      ok: false,
      error: `Multiple MIDI clips selected. Pass clipId (and optional trackId): ${formatClipCandidates(validFromSelection)}`,
    };
  }

  if (lockedFromSelection.length === 1) {
    return {
      ok: false,
      error: `Clip "${lockedFromSelection[0].name}" is locked.`,
    };
  }

  if (lockedFromSelection.length > 1) {
    return {
      ok: false,
      error: `Selected MIDI clips are locked. Pass clipId for an unlocked clip: ${formatClipCandidates(lockedFromSelection)}`,
    };
  }

  const hasSelectedClipIds = project.selection.clipIds.length > 0;
  if (hasSelectedClipIds && !trackId) {
    return {
      ok: false,
      error:
        "Selected clip is not a MIDI clip. Pass clipId for a MIDI clip, or trackId with barRange to target by scope.",
    };
  }

  const effectiveBarRange = barRange ?? project.selection.barRange;
  if (!effectiveBarRange) {
    return {
      ok: false,
      error:
        "No MIDI clip selected. Pass clipId or select a single MIDI clip, or provide barRange.",
    };
  }

  const overlapping = listMidiClips(project, trackId).filter(
    (candidate) => {
      const found = findMidiClipById(project, candidate.clipId);
      return (
        found != null &&
        midiClipOverlapsBarRange(found.clip, effectiveBarRange, project.timeSignature)
      );
    },
  );

  if (overlapping.length === 1) {
    const found = findMidiClipById(project, overlapping[0].clipId)!;
    return { ok: true, trackId: found.trackId, clip: found.clip };
  }

  if (overlapping.length === 0) {
    return {
      ok: false,
      error: `No MIDI clip overlaps bars ${effectiveBarRange.startBar + 1}–${effectiveBarRange.endBar}. Pass clipId or trackId.`,
    };
  }

  return {
    ok: false,
    error: `Multiple MIDI clips overlap the bar range. Pass clipId (and optional trackId): ${formatClipCandidates(overlapping)}`,
  };
}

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
  noteIds: readonly string[],
  ops: readonly EditNotesOp[],
  bounds: ClipBounds,
): MidiNote[] {
  let next = [...notes];
  let targetIds = noteIds;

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
      case "arpeggiate":
      case "strum":
        ({ notes: next, selectedIds: targetIds } = editSelectedChords(next, targetIds, op));
        // It is cut off there, which a later op that removes notes would hide.
        if (next.length > MAX_NOTES_PER_CLIP) return next;
        break;
      case "shorten": {
        const targets = new Set(targetIds);
        next = next.map((note) =>
          targets.has(note.id) && note.startBeat + note.durationBeats > op.endBeat
            ? applyResizeEndEdit(note, op.endBeat, bounds, null)
            : note,
        );
        break;
      }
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
      case "arpeggiate":
        return `arpeggiate ${op.direction} at ${op.speed} over ${op.octaves} octave${op.octaves === 1 ? "" : "s"}`;
      case "strum":
        return `strum ${op.direction} ×${op.amount}`;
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
  trackId?: string;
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
  const resolved = resolveTargetMidiClip(
    project,
    input.clipId,
    input.trackId,
    input.barRange,
  );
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

  if (nextNotes.length > MAX_NOTES_PER_CLIP) {
    return {
      ok: false,
      error: `That makes more than ${MAX_NOTES_PER_CLIP} notes, which is all a clip can hold. Use a slower speed or fewer bars.`,
    };
  }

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
