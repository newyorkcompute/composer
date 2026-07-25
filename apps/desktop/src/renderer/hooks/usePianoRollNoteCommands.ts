"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";
import {
  createNoteId,
  type MidiClip,
  type MidiNote,
  type Project,
  type StoreAction,
  type TrackId,
} from "@/lib/project";
import { pointToPitch } from "@/lib/editor/piano-roll";
import {
  getActiveEditingSurface,
} from "@/lib/editor/active-editing-surface";
import {
  domElementToEditorKeyboardNode,
  shouldHandlePianoRollClipboardKey,
  shouldHandlePianoRollNoteDeleteKey,
} from "@/lib/editor/editor-history-shortcut";
import {
  buildPastedNotes,
  clientPointToGridContent,
  clipBoundsFromClip,
  deleteSelectedNotes,
  gridContentPointToSnappedBeatPitch,
  isNoOpNoteEdit,
  normalizeNotesForClipboard,
  quantizeSelectedNotes,
  setSelectedNotesVelocity,
  type PianoRollNoteClipboard,
} from "@/lib/editor/piano-roll-note-edit";
type UsePianoRollNoteCommandsOptions = {
  project: Project;
  dispatch: (action: StoreAction) => void;
  selectedClip: MidiClip | null;
  trackId: TrackId | null;
  isNotesEditable: boolean;
  isPreviewClip: boolean;
  isLockedClip: boolean;
  selectedNoteIds: readonly string[];
  selectedClipNoteIds: string[];
  selectedSourceDuration: number;
  selectedSourceBounds: { startBeat: number; durationBeats: number } | null;
  snapBeats: number | null;
  pixelsPerBeat: number;
  rowHeight: number;
  gridContentRef: RefObject<HTMLDivElement | null>;
  suppressGridClickRef: RefObject<boolean>;
  velocityDraft: number | null;
  setVelocityDraft: (value: number | null) => void;
};

export function usePianoRollNoteCommands(options: UsePianoRollNoteCommandsOptions) {
  const {
    project,
    dispatch,
    selectedClip,
    trackId,
    isNotesEditable,
    isPreviewClip,
    isLockedClip,
    selectedNoteIds,
    selectedClipNoteIds,
    selectedSourceDuration,
    selectedSourceBounds,
    snapBeats,
    pixelsPerBeat,
    rowHeight,
    gridContentRef,
    suppressGridClickRef,
    velocityDraft,
    setVelocityDraft,
  } = options;

  const gridPointerRef = useRef<{ x: number; y: number } | null>(null);
  const noteClipboardRef = useRef<PianoRollNoteClipboard | null>(null);

  const commitClipNotes = useCallback(
    (notes: readonly MidiNote[]) => {
      if (!selectedClip || !trackId || !isNotesEditable) return;
      dispatch({
        type: "COMMIT_PATCHES",
        patches: [
          {
            type: "setMidiClipNotes",
            trackId,
            clipId: selectedClip.id,
            notes,
          },
        ],
      });
    },
    [dispatch, isNotesEditable, selectedClip, trackId],
  );

  useEffect(() => {
    setVelocityDraft(null);
  }, [selectedClip?.id, selectedClipNoteIds, setVelocityDraft]);

  const commitSelectedVelocity = useCallback(
    (velocity: number) => {
      if (
        !selectedClip ||
        !trackId ||
        !isNotesEditable ||
        selectedClipNoteIds.length === 0
      ) {
        return;
      }
      const notes = setSelectedNotesVelocity(
        selectedClip.notes,
        selectedClipNoteIds,
        velocity,
      );
      if (isNoOpNoteEdit(selectedClip.notes, notes)) return;
      commitClipNotes(notes);
    },
    [
      commitClipNotes,
      isNotesEditable,
      selectedClip,
      selectedClipNoteIds,
      trackId,
    ],
  );

  const commitVelocityDraft = useCallback(() => {
    if (velocityDraft === null) return;
    commitSelectedVelocity(velocityDraft);
    setVelocityDraft(null);
  }, [commitSelectedVelocity, velocityDraft, setVelocityDraft]);

  const handleQuantizeSelectedNotes = useCallback(() => {
    if (
      !selectedClip ||
      !trackId ||
      !isNotesEditable ||
      selectedClipNoteIds.length === 0 ||
      snapBeats === null
    ) {
      return;
    }
    const notes = quantizeSelectedNotes(
      selectedClip.notes,
      selectedClipNoteIds,
      snapBeats,
      clipBoundsFromClip(selectedSourceBounds ?? selectedClip),
    );
    if (isNoOpNoteEdit(selectedClip.notes, notes)) return;
    commitClipNotes(notes);
  }, [
    commitClipNotes,
    isNotesEditable,
    selectedClip,
    selectedClipNoteIds,
    selectedSourceBounds,
    snapBeats,
    trackId,
  ]);

  const handleNoteSelection = useCallback(
    (noteId: string, additive: boolean) => {
      if (!selectedClip || isPreviewClip) return;
      const noteIds = additive
        ? selectedNoteIds.includes(noteId)
          ? selectedNoteIds.filter((id) => id !== noteId)
          : [...selectedNoteIds, noteId]
        : [noteId];
      dispatch({
        type: "SET_SELECTION",
        selection: { ...project.selection, noteIds },
      });
    },
    [dispatch, project.selection, selectedClip, isPreviewClip, selectedNoteIds],
  );

  const updateGridPointer = useCallback((clientX: number, clientY: number) => {
    const grid = gridContentRef.current;
    if (!grid) return;
    const rect = grid.getBoundingClientRect();
    gridPointerRef.current = clientPointToGridContent({
      clientX,
      clientY,
      gridRect: rect,
    });
  }, [gridContentRef]);

  const handleCopySelectedNotes = useCallback(() => {
    if (!selectedClip || !isNotesEditable || selectedClipNoteIds.length === 0) {
      return;
    }
    const selectedNoteIdSet = new Set(selectedClipNoteIds);
    const selectedNotes = selectedClip.notes.filter((note) =>
      selectedNoteIdSet.has(note.id),
    );
    noteClipboardRef.current = normalizeNotesForClipboard(selectedNotes);
  }, [isNotesEditable, selectedClip, selectedClipNoteIds]);

  const handlePasteNotes = useCallback(() => {
    const clipboard = noteClipboardRef.current;
    const pointer = gridPointerRef.current;
    if (!selectedClip || !trackId || !isNotesEditable || !clipboard || !pointer) {
      return;
    }

    const { beat, pitch } = gridContentPointToSnappedBeatPitch({
      x: pointer.x,
      y: pointer.y,
      clipStartBeat: selectedClip.startBeat,
      clipDurationBeats: selectedSourceDuration,
      pixelsPerBeat,
      rowHeight,
      snapBeats,
    });
    const pasted = buildPastedNotes({
      clipboard,
      anchorBeat: beat,
      anchorPitch: pitch,
      bounds: clipBoundsFromClip(selectedSourceBounds ?? selectedClip),
    }).map((note) => ({
      ...note,
      id: createNoteId(),
    }));

    if (pasted.length === 0) return;

    commitClipNotes([...selectedClip.notes, ...pasted]);
    dispatch({
      type: "SET_SELECTION",
      selection: {
        ...project.selection,
        noteIds: pasted.map((note) => note.id),
      },
    });
  }, [
    commitClipNotes,
    dispatch,
    isNotesEditable,
    pixelsPerBeat,
    project.selection,
    rowHeight,
    selectedClip,
    selectedSourceBounds,
    selectedSourceDuration,
    snapBeats,
    trackId,
  ]);

  const handleDeleteSelectedNotes = useCallback(() => {
    if (
      !selectedClip ||
      !trackId ||
      !isNotesEditable ||
      selectedClipNoteIds.length === 0
    ) {
      return;
    }
    const notes = deleteSelectedNotes(selectedClip.notes, selectedClipNoteIds);
    if (isNoOpNoteEdit(selectedClip.notes, notes)) return;
    commitClipNotes(notes);
    dispatch({
      type: "SET_SELECTION",
      selection: { ...project.selection, noteIds: [] },
    });
  }, [
    commitClipNotes,
    dispatch,
    isNotesEditable,
    project.selection,
    selectedClip,
    selectedClipNoteIds,
    trackId,
  ]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;

      const target = domElementToEditorKeyboardNode(
        event.target instanceof Element ? event.target : null,
      );

      const clipboardAction = shouldHandlePianoRollClipboardKey({
        key: event.key,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
        repeat: event.repeat,
        target,
        activeEditingSurface: getActiveEditingSurface(),
        hasEditableClip: Boolean(selectedClip && trackId),
        isPreviewClip,
        isLockedClip,
        hasNoteSelection: selectedClipNoteIds.length > 0,
        hasClipboard: noteClipboardRef.current !== null,
        hasGridPointer: gridPointerRef.current !== null,
      });
      if (clipboardAction) {
        event.preventDefault();
        if (clipboardAction === "copy") {
          handleCopySelectedNotes();
        } else {
          handlePasteNotes();
        }
        return;
      }

      if (
        !shouldHandlePianoRollNoteDeleteKey({
          key: event.key,
          metaKey: event.metaKey,
          ctrlKey: event.ctrlKey,
          altKey: event.altKey,
          repeat: event.repeat,
          target,
          activeEditingSurface: getActiveEditingSurface(),
          isPreviewClip,
          isLockedClip,
          hasNoteSelection: selectedClipNoteIds.length > 0,
        })
      ) {
        return;
      }
      event.preventDefault();
      handleDeleteSelectedNotes();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    handleCopySelectedNotes,
    handleDeleteSelectedNotes,
    handlePasteNotes,
    isLockedClip,
    isPreviewClip,
    selectedClip,
    selectedClipNoteIds.length,
    trackId,
  ]);

  const handleGridPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      updateGridPointer(event.clientX, event.clientY);
    },
    [updateGridPointer],
  );

  const handleGridClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!selectedClip || !isNotesEditable) return;
      if (suppressGridClickRef.current) {
        suppressGridClickRef.current = false;
        return;
      }
      if (!trackId) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const beat = selectedClip.startBeat + x / pixelsPerBeat;
      const pitch = pointToPitch(y, rowHeight);
      const defaultDurationBeats = 0.5;
      const snappedRawBeat =
        snapBeats === null || snapBeats <= 0
          ? beat
          : Math.round(beat / snapBeats) * snapBeats;
      const maxStartBeat = Math.max(
        selectedClip.startBeat,
        selectedClip.startBeat + selectedSourceDuration - defaultDurationBeats,
      );
      const snappedBeat = Math.min(
        maxStartBeat,
        Math.max(selectedClip.startBeat, snappedRawBeat),
      );

      const newNote: MidiNote = {
        id: createNoteId(),
        pitch,
        startBeat: snappedBeat,
        durationBeats: defaultDurationBeats,
        velocity: 90,
      };

      commitClipNotes([...selectedClip.notes, newNote]);
      dispatch({
        type: "SET_SELECTION",
        selection: {
          ...project.selection,
          noteIds: [newNote.id],
        },
      });
    },
    [
      commitClipNotes,
      dispatch,
      isNotesEditable,
      project.selection,
      selectedClip,
      selectedSourceDuration,
      pixelsPerBeat,
      rowHeight,
      snapBeats,
      suppressGridClickRef,
      trackId,
    ],
  );

  return {
    commitClipNotes,
    commitVelocityDraft,
    handleQuantizeSelectedNotes,
    handleNoteSelection,
    handleDeleteSelectedNotes,
    handleGridPointerMove,
    handleGridClick,
    updateGridPointer,
    gridPointerRef,
  };
}
