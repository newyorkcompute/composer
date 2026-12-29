"use client";

import { useRef } from "react";
import type { ChordEdit, MidiClip, MidiNote } from "@composer/song";
import { MAX_NOTES_PER_CLIP } from "@composer/song/project-file";
import { useArrangementSession, type ChordEdits } from "@/hooks/useArrangementSession";
import { editSelectedChords, isNoOpNoteEdit } from "@/lib/editor/piano-roll-note-edit";

type ClipSelection = { notes: readonly MidiNote[]; selectedIds: readonly string[] };

export type ChordTools = {
  edits: ChordEdits;
  /** Edits the selected chords with the settings used last. */
  start: (type: ChordEdit["type"]) => void;
  /** Edits the same chords again with other settings. */
  adjust: (edit: ChordEdit) => void;
};

/** Arpeggiate and Strum in the piano roll. Trying several settings is one undo step. */
export function useChordTools({
  selectedClip,
  selectedClipNoteIds,
  commitClipNotes,
  selectNotes,
}: {
  selectedClip: MidiClip | null;
  selectedClipNoteIds: readonly string[];
  commitClipNotes: (notes: readonly MidiNote[], options: { joinsLastEdit: boolean }) => void;
  selectNotes: (noteIds: readonly string[]) => void;
}): ChordTools {
  const { chordEdits, setChordEdits } = useArrangementSession();
  /** The chords as they were, which an arpeggio no longer shows, and what became of them. */
  const lastRef = useRef<{
    type: ChordEdit["type"];
    before: ClipSelection;
    after: ClipSelection;
    joinsLastEdit: boolean;
  } | null>(null);

  /** The last edit, unless the notes or the selection changed since. */
  const lastEditOf = (type: ChordEdit["type"], { notes }: MidiClip) => {
    const last = lastRef.current;
    if (last?.type !== type) return null;
    const selected = new Set(selectedClipNoteIds);
    const isSameSelection =
      selected.size === last.after.selectedIds.length &&
      last.after.selectedIds.every((id) => selected.has(id));
    return isSameSelection && isNoOpNoteEdit(last.after.notes, notes) ? last : null;
  };

  const adjust = (edit: ChordEdit) => {
    setChordEdits({ ...chordEdits, [edit.type]: edit });
    if (!selectedClip) return;
    const last = lastEditOf(edit.type, selectedClip);
    const before = last?.before ?? {
      notes: selectedClip.notes,
      selectedIds: selectedClipNoteIds,
    };
    const after = editSelectedChords(before.notes, before.selectedIds, edit);
    if (after.notes.length > MAX_NOTES_PER_CLIP) return;
    const joinsLastEdit = last?.joinsLastEdit ?? false;
    const isChanged = !isNoOpNoteEdit(selectedClip.notes, after.notes);
    if (isChanged) {
      commitClipNotes(after.notes, { joinsLastEdit });
      selectNotes(after.selectedIds);
    }
    lastRef.current = {
      type: edit.type,
      before,
      after,
      joinsLastEdit: joinsLastEdit || isChanged,
    };
  };

  const start = (type: ChordEdit["type"]) => {
    const last = selectedClip && lastEditOf(type, selectedClip);
    if (last) {
      // Reopened to change the settings. Other edits may have come in between.
      last.joinsLastEdit = false;
    } else {
      adjust(chordEdits[type]);
    }
  };

  return { edits: chordEdits, start, adjust };
}
