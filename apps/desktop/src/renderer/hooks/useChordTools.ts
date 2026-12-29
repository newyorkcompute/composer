"use client";

import { useRef } from "react";
import {
  nextRevision,
  type ChordEdit,
  type MidiClip,
  type MidiNote,
  type ProjectStore,
} from "@composer/song";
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
  store,
  selectedClip,
  selectedClipNoteIds,
  commitClipNotes,
  selectNotes,
}: {
  store: Pick<ProjectStore, "contentRevision" | "past" | "future">;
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
    /** The version of the song it made. Null when the next change is an undo step of its own. */
    revision: number | null;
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
    if (!selectedClip) return;
    const last = lastEditOf(edit.type, selectedClip);
    const before = last?.before ?? {
      notes: selectedClip.notes,
      selectedIds: selectedClipNoteIds,
    };
    const after = editSelectedChords(before.notes, before.selectedIds, edit);
    if (after.notes.length > MAX_NOTES_PER_CLIP) return;
    setChordEdits({ ...chordEdits, [edit.type]: edit });

    // Another edit may have come in between, such as one from the chat.
    const joinsLastEdit = last?.revision === store.contentRevision;
    const isChanged = !isNoOpNoteEdit(selectedClip.notes, after.notes);
    if (isChanged) {
      commitClipNotes(after.notes, { joinsLastEdit });
      selectNotes(after.selectedIds);
    }
    const unchangedRevision = joinsLastEdit ? store.contentRevision : null;
    lastRef.current = {
      type: edit.type,
      before,
      after,
      revision: isChanged ? nextRevision(store) : unchangedRevision,
    };
  };

  const start = (type: ChordEdit["type"]) => {
    const last = selectedClip && lastEditOf(type, selectedClip);
    if (last) {
      // Reopened to change the settings, which is a step of its own.
      last.revision = null;
    } else {
      adjust(chordEdits[type]);
    }
  };

  return { edits: chordEdits, start, adjust };
}
