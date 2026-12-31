"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";
import {
  createNoteId,
  type MidiClip,
  type MidiNote,
  type Project,
  type StoreAction,
  type TrackId,
} from "@composer/song";
import { pointToPitch } from "@/lib/editor/piano-roll";
import {
  getActiveEditingSurface,
} from "@/lib/editor/active-editing-surface";
import { domElementToEditorKeyboardNode } from "@/lib/editor/editor-history-shortcut";
import { resolvePianoRollNoteShortcut } from "@/lib/editor/piano-roll-note-shortcut";
import { buildDuplicatedNotes, nudgeSelectedNotes } from "@/lib/editor/piano-roll-note-steps";
import { scrollOffsetToReveal } from "@/lib/editor/viewport-window";
import {
  buildPastedNotes,
  clientPointToGridContent,
  clipBoundsFromClip,
  deleteSelectedNotes,
  getNoteAggregateBounds,
  getSelectedNotes,
  gridContentPointToSnappedBeatPitch,
  isNoOpNoteEdit,
  newNoteDurationBeats,
  normalizeNotesForClipboard,
  noteToVisualRect,
  quantizeSelectedNotes,
  shiftSelectedNotesVelocity,
  type NotePosition,
  type PianoRollNoteClipboard,
  type QuantizeFeel,
} from "@/lib/editor/piano-roll-note-edit";
import { SNAP_GRIDS, type SnapMode } from "@composer/song/snap-grid";

type UsePianoRollNoteCommandsOptions = {
  project: Project;
  dispatch: (action: StoreAction) => void;
  selectedClip: MidiClip | null;
  trackId: TrackId | null;
  isNotesEditable: boolean;
  isPreviewClip: boolean;
  selectedNoteIds: readonly string[];
  selectedClipNoteIds: string[];
  selectedSourceDuration: number;
  selectedSourceBounds: { startBeat: number; durationBeats: number } | null;
  snapMode: SnapMode;
  snapBeats: number | null;
  pixelsPerBeat: number;
  rowHeight: number;
  gridScrollRef: RefObject<HTMLDivElement | null>;
  gridContentRef: RefObject<HTMLDivElement | null>;
  suppressGridClickRef: RefObject<boolean>;
  quantizeFeel: QuantizeFeel;
  setVelocityDelta: (delta: number | null) => void;
};

export function usePianoRollNoteCommands(options: UsePianoRollNoteCommandsOptions) {
  const {
    project,
    dispatch,
    selectedClip,
    trackId,
    isNotesEditable,
    isPreviewClip,
    selectedNoteIds,
    selectedClipNoteIds,
    selectedSourceDuration,
    selectedSourceBounds,
    snapMode,
    snapBeats,
    pixelsPerBeat,
    rowHeight,
    gridScrollRef,
    gridContentRef,
    suppressGridClickRef,
    quantizeFeel,
    setVelocityDelta,
  } = options;

  const gridPointerRef = useRef<{ x: number; y: number } | null>(null);
  const noteClipboardRef = useRef<PianoRollNoteClipboard | null>(null);

  /** Notes as the last nudge left them, to tell whether a held key is still moving them. */
  const nudgedNotesRef = useRef<readonly MidiNote[] | null>(null);

  const commitClipNotes = useCallback(
    (notes: readonly MidiNote[], { joinsLastEdit }: { joinsLastEdit?: boolean } = {}) => {
      if (!selectedClip || !trackId || !isNotesEditable) return;
      dispatch({
        type: "COMMIT_PATCHES",
        joinsLastEdit,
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

  const selectNotes = useCallback(
    (noteIds: readonly string[]) => {
      dispatch({ type: "SET_SELECTION", selection: { ...project.selection, noteIds } });
    },
    [dispatch, project.selection],
  );

  const addNotes = useCallback(
    (added: readonly Omit<MidiNote, "id">[]) => {
      if (!selectedClip || added.length === 0) return;
      const notes = added.map((note) => ({ ...note, id: createNoteId() }));
      commitClipNotes([...selectedClip.notes, ...notes]);
      selectNotes(notes.map((note) => note.id));
    },
    [commitClipNotes, selectNotes, selectedClip],
  );

  const revealNotes = useCallback(
    (notes: readonly NotePosition[]) => {
      const scroller = gridScrollRef.current;
      const group = getNoteAggregateBounds(notes);
      if (!scroller || !group || !selectedClip) return;
      const grid = { clipStartBeat: selectedClip.startBeat, pixelsPerBeat, rowHeight };
      const durationBeats = group.maxEndBeat - group.minStartBeat;
      const startBeat = group.minStartBeat;
      const { left, right, top } = noteToVisualRect({
        note: { startBeat, durationBeats, pitch: group.maxPitch },
        ...grid,
      });
      const { bottom } = noteToVisualRect({
        note: { startBeat, durationBeats, pitch: group.minPitch },
        ...grid,
      });
      scroller.scrollTo(
        scrollOffsetToReveal(scroller.scrollLeft, scroller.clientWidth, left, right),
        scrollOffsetToReveal(scroller.scrollTop, scroller.clientHeight, top, bottom),
      );
    },
    [gridScrollRef, pixelsPerBeat, rowHeight, selectedClip],
  );

  useEffect(() => {
    setVelocityDelta(null);
  }, [selectedClip?.id, selectedClipNoteIds, setVelocityDelta]);

  const commitVelocityDelta = useCallback(
    (delta: number) => {
      setVelocityDelta(null);
      if (!selectedClip) return;
      const notes = shiftSelectedNotesVelocity(
        selectedClip.notes,
        selectedClipNoteIds,
        delta,
      );
      if (isNoOpNoteEdit(selectedClip.notes, notes)) return;
      commitClipNotes(notes);
    },
    [commitClipNotes, selectedClip, selectedClipNoteIds, setVelocityDelta],
  );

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
      { ...quantizeFeel, swing: SNAP_GRIDS[snapMode].canSwing ? quantizeFeel.swing : 0 },
    );
    if (isNoOpNoteEdit(selectedClip.notes, notes)) return;
    commitClipNotes(notes);
  }, [
    commitClipNotes,
    isNotesEditable,
    quantizeFeel,
    selectedClip,
    selectedClipNoteIds,
    selectedSourceBounds,
    snapBeats,
    snapMode,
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
      selectNotes(noteIds);
    },
    [selectNotes, selectedClip, isPreviewClip, selectedNoteIds],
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
    });
    addNotes(pasted);
  }, [
    addNotes,
    isNotesEditable,
    pixelsPerBeat,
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
    selectNotes([]);
  }, [
    commitClipNotes,
    isNotesEditable,
    selectNotes,
    selectedClip,
    selectedClipNoteIds,
    trackId,
  ]);

  const handleSelectAllNotes = useCallback(() => {
    if (selectedClip) selectNotes(selectedClip.notes.map((note) => note.id));
  }, [selectNotes, selectedClip]);

  const handleDuplicateSelectedNotes = useCallback(() => {
    if (!selectedClip) return;
    const copies = buildDuplicatedNotes(
      selectedClip.notes,
      selectedClipNoteIds,
      snapBeats,
      clipBoundsFromClip(selectedSourceBounds ?? selectedClip),
    );
    addNotes(copies);
    revealNotes(copies);
  }, [addNotes, revealNotes, selectedClip, selectedClipNoteIds, selectedSourceBounds, snapBeats]);

  const handleNudgeSelectedNotes = useCallback(
    (steps: { gridSteps: number; semitones: number }, isKeyHeld: boolean) => {
      if (!selectedClip) return;
      const notes = nudgeSelectedNotes(
        selectedClip.notes,
        selectedClipNoteIds,
        steps,
        snapBeats,
        clipBoundsFromClip(selectedSourceBounds ?? selectedClip),
      );
      if (isNoOpNoteEdit(selectedClip.notes, notes)) return;
      const nudgedNotes = nudgedNotesRef.current;
      commitClipNotes(notes, {
        joinsLastEdit:
          isKeyHeld && nudgedNotes !== null && isNoOpNoteEdit(nudgedNotes, selectedClip.notes),
      });
      nudgedNotesRef.current = notes;
      revealNotes(getSelectedNotes(notes, selectedClipNoteIds));
    },
    [
      commitClipNotes,
      revealNotes,
      selectedClip,
      selectedClipNoteIds,
      selectedSourceBounds,
      snapBeats,
    ],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;

      const shortcut = resolvePianoRollNoteShortcut({
        key: event.key,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
        repeat: event.repeat,
        target: domElementToEditorKeyboardNode(
          event.target instanceof Element ? event.target : null,
        ),
        activeEditingSurface: getActiveEditingSurface(),
        canSelectNotes: selectedClip !== null && !isPreviewClip,
        canEditNotes: isNotesEditable,
        hasNoteSelection: selectedClipNoteIds.length > 0,
        canPaste: noteClipboardRef.current !== null && gridPointerRef.current !== null,
      });
      if (!shortcut) return;

      event.preventDefault();
      switch (shortcut.type) {
        case "select-all":
          handleSelectAllNotes();
          break;
        case "cut":
          handleCopySelectedNotes();
          handleDeleteSelectedNotes();
          break;
        case "copy":
          handleCopySelectedNotes();
          break;
        case "paste":
          handlePasteNotes();
          break;
        case "duplicate":
          handleDuplicateSelectedNotes();
          break;
        case "delete":
          handleDeleteSelectedNotes();
          break;
        case "nudge":
          handleNudgeSelectedNotes(shortcut, event.repeat);
          break;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    handleCopySelectedNotes,
    handleDeleteSelectedNotes,
    handleDuplicateSelectedNotes,
    handleNudgeSelectedNotes,
    handlePasteNotes,
    handleSelectAllNotes,
    isNotesEditable,
    isPreviewClip,
    selectedClip,
    selectedClipNoteIds.length,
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
      const durationBeats = newNoteDurationBeats(snapBeats);
      const snappedRawBeat =
        snapBeats === null || snapBeats <= 0
          ? beat
          : Math.round(beat / snapBeats) * snapBeats;
      const maxStartBeat = Math.max(
        selectedClip.startBeat,
        selectedClip.startBeat + selectedSourceDuration - durationBeats,
      );
      const snappedBeat = Math.min(
        maxStartBeat,
        Math.max(selectedClip.startBeat, snappedRawBeat),
      );

      // The second click of a double-click lands beside the new note when it snapped away.
      const existing = selectedClip.notes.find(
        (note) => note.pitch === pitch && note.startBeat === snappedBeat,
      );
      if (existing) return selectNotes([existing.id]);
      addNotes([{ pitch, startBeat: snappedBeat, durationBeats, velocity: 90 }]);
    },
    [
      addNotes,
      isNotesEditable,
      selectNotes,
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
    addNotes,
    selectNotes,
    commitClipNotes,
    commitVelocityDelta,
    handleQuantizeSelectedNotes,
    handleNoteSelection,
    handleDeleteSelectedNotes,
    handleGridPointerMove,
    handleGridClick,
    updateGridPointer,
    gridPointerRef,
  };
}
