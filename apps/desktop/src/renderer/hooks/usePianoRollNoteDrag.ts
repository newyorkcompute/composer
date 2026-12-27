"use client";

import { useCallback, useEffect, useRef, useState, type RefObject, useLayoutEffect } from "react";
import {
  buildNoteDragPreviewAtClient,
  clipBoundsFromClip,
  getSelectedNotes,
  hasExceededDragThreshold,
  hitTestNoteEdge,
  isNoOpNoteEdit,
  type NoteDragMode,
} from "@/lib/editor/piano-roll-note-edit";
import { resolveClipDragFlushClient } from "@/lib/editor/clip-drag-flush";
import { applyActiveClipDragCursor, clearActiveClipDragCursor } from "@/lib/editor/clip-cursors";
import {
  bindWindowPointerListeners,
  type WindowPointerListenerHandlers,
} from "@/lib/editor/window-pointer-session";
import { paintNoteDragPreviewStyles } from "@/lib/editor/piano-roll-drag-preview";
import { syncNoteDragPitchAudition } from "@/lib/editor/piano-roll-audition";
import type { MidiClip, MidiNote, Project, StoreAction } from "@composer/song";

type NoteDragState = {
  mode: NoteDragMode;
  noteId: string;
  selectedIds: readonly string[];
  startNotes: readonly MidiNote[];
  startClientX: number;
  startClientY: number;
  additive: boolean;
  /** Whether the note was selected before the click. */
  wasSelected: boolean;
  didDrag: boolean;
  /** Option is held: the notes stay, and the drag moves copies of them. */
  copies: boolean;
  /** Command or Control is held. */
  ignoresGrid: boolean;
  pointerId: number;
  previewNotes: readonly MidiNote[] | null;
  pendingMoveClient: { clientX: number; clientY: number } | null;
  movePreviewRafId: number | null;
  lastClientX: number;
  lastClientY: number;
  /** Pitch currently sounding from drag audition; released on finish. */
  auditionedPitch: number | null;
  unbindWindowListeners: (() => void) | null;
};

export type UsePianoRollNoteDragOptions = {
  noteDragRef: RefObject<unknown | null>;
  suppressGridClickRef: RefObject<boolean>;
  setDraggingNoteIds: (ids: readonly string[] | null) => void;
  selectedClip: MidiClip | null;
  isPreviewClip: boolean;
  isLockedClip: boolean;
  selectedNoteIds: readonly string[];
  project: Project;
  dispatch: (action: StoreAction) => void;
  pixelsPerBeat: number;
  rowHeight: number;
  selectedSourceBounds: { startBeat: number; durationBeats: number } | null;
  snapBeats: number | null;
  addNotes: (notes: readonly MidiNote[]) => void;
  commitClipNotes: (notes: readonly MidiNote[]) => void;
  handleNoteSelection: (noteId: string, additive: boolean) => void;
  auditionNoteOn?: (pitch: number, velocity: number) => void;
  auditionNoteOff?: (pitch: number) => void;
};

export function usePianoRollNoteDrag({
  noteDragRef,
  suppressGridClickRef,
  setDraggingNoteIds,
  selectedClip,
  isPreviewClip,
  isLockedClip,
  selectedNoteIds,
  project,
  dispatch,
  pixelsPerBeat,
  rowHeight,
  selectedSourceBounds,
  snapBeats,
  addNotes,
  commitClipNotes,
  handleNoteSelection,
  auditionNoteOn,
  auditionNoteOff,
}: UsePianoRollNoteDragOptions) {
  const noteDragRefTyped = noteDragRef as RefObject<NoteDragState | null>;
  const noteElementsByIdRef = useRef(new Map<string, HTMLElement>());
  const noteElementCallbacksRef = useRef(
    new Map<string, (element: HTMLElement | null) => void>(),
  );

  /** Where notes stay while copies of them are dragged. */
  const [notesLeftInPlace, setNotesLeftInPlace] = useState<readonly MidiNote[]>([]);

  const latest = useRef({
    selectedClip,
    isPreviewClip,
    isLockedClip,
    selectedNoteIds,
    project,
    dispatch,
    handleNoteSelection,
    setDraggingNoteIds,
    auditionNoteOn,
    auditionNoteOff,
  });
  useLayoutEffect(() => {
    latest.current = {
      selectedClip,
      isPreviewClip,
      isLockedClip,
      selectedNoteIds,
      project,
      dispatch,
      handleNoteSelection,
      setDraggingNoteIds,
      auditionNoteOn,
      auditionNoteOff,
    };
  });

  const bindNoteElement = useCallback((noteId: string) => {
    let callback = noteElementCallbacksRef.current.get(noteId);
    if (!callback) {
      callback = (element: HTMLElement | null) => {
        if (element) {
          noteElementsByIdRef.current.set(noteId, element);
        } else {
          noteElementsByIdRef.current.delete(noteId);
        }
      };
      noteElementCallbacksRef.current.set(noteId, callback);
    }
    return callback;
  }, []);

  const paintImperativeNoteDragPreview = useCallback(
    (notes: readonly MidiNote[], selectedIds: readonly string[]) => {
      if (!selectedClip) return;
      paintNoteDragPreviewStyles({
        notes,
        selectedIds,
        clipStartBeat: selectedClip.startBeat,
        pixelsPerBeat,
        rowHeight,
        noteElementsById: noteElementsByIdRef.current,
      });
    },
    [pixelsPerBeat, rowHeight, selectedClip],
  );

  const applyNoteDragPreview = useCallback(
    (drag: NoteDragState, clientX: number, clientY: number) => {
      if (!selectedClip) return;
      drag.lastClientX = clientX;
      drag.lastClientY = clientY;
      const nextNotes = buildNoteDragPreviewAtClient({
        startNotes: drag.startNotes,
        mode: drag.mode,
        grabbedNoteId: drag.noteId,
        selectedIds: drag.selectedIds,
        startClientX: drag.startClientX,
        startClientY: drag.startClientY,
        clientX,
        clientY,
        pixelsPerBeat,
        rowHeight,
        bounds: clipBoundsFromClip(selectedSourceBounds ?? selectedClip),
        snapBeats: drag.ignoresGrid ? null : snapBeats,
      });
      drag.previewNotes = nextNotes;
      paintImperativeNoteDragPreview(nextNotes, drag.selectedIds);
      drag.auditionedPitch = syncNoteDragPitchAudition({
        mode: drag.mode,
        grabbedNoteId: drag.noteId,
        previewNotes: nextNotes,
        auditionedPitch: drag.auditionedPitch,
        auditionNoteOn: latest.current.auditionNoteOn,
        auditionNoteOff: latest.current.auditionNoteOff,
      });
    },
    [
      paintImperativeNoteDragPreview,
      pixelsPerBeat,
      rowHeight,
      selectedClip,
      selectedSourceBounds,
      snapBeats,
    ],
  );

  const queueNoteDragPreview = useCallback(
    (drag: NoteDragState, clientX: number, clientY: number) => {
      drag.pendingMoveClient = { clientX, clientY };
      if (drag.movePreviewRafId !== null) return;

      drag.movePreviewRafId = window.requestAnimationFrame(() => {
        drag.movePreviewRafId = null;
        const pending = drag.pendingMoveClient;
        drag.pendingMoveClient = null;
        if (!pending) return;
        applyNoteDragPreview(drag, pending.clientX, pending.clientY);
      });
    },
    [applyNoteDragPreview],
  );

  const finishNoteDrag = useCallback(
    (
      pointerId: number,
      commit: boolean,
      finalClientX?: number,
      finalClientY?: number,
    ) => {
      const drag = noteDragRefTyped.current;
      if (!drag || drag.pointerId !== pointerId) return;

      drag.unbindWindowListeners?.();
      drag.unbindWindowListeners = null;
      if (drag.movePreviewRafId !== null) {
        window.cancelAnimationFrame(drag.movePreviewRafId);
        drag.movePreviewRafId = null;
      }

      if (drag.didDrag && commit) {
        const flushed = resolveClipDragFlushClient(
          finalClientX,
          finalClientY,
          drag.pendingMoveClient,
          drag.lastClientX,
          drag.lastClientY,
        );
        drag.pendingMoveClient = null;
        applyNoteDragPreview(drag, flushed.clientX, flushed.clientY);
      } else {
        drag.pendingMoveClient = null;
      }

      if (drag.didDrag) {
        suppressGridClickRef.current = true;
        window.setTimeout(() => {
          suppressGridClickRef.current = false;
        }, 0);
        if (
          commit &&
          drag.previewNotes &&
          !isNoOpNoteEdit(drag.startNotes, drag.previewNotes)
        ) {
          if (drag.copies) {
            paintImperativeNoteDragPreview(drag.startNotes, drag.selectedIds);
            addNotes(getSelectedNotes(drag.previewNotes, drag.selectedIds));
          } else {
            commitClipNotes(drag.previewNotes);
          }
        } else {
          paintImperativeNoteDragPreview(drag.startNotes, drag.selectedIds);
        }
        clearActiveClipDragCursor();
        setNotesLeftInPlace([]);
      } else if (!drag.additive || drag.wasSelected) {
        handleNoteSelection(drag.noteId, drag.additive);
      }

      if (drag.auditionedPitch !== null) {
        latest.current.auditionNoteOff?.(drag.auditionedPitch);
        drag.auditionedPitch = null;
      }

      noteDragRefTyped.current = null;
      setDraggingNoteIds(null);
    },
    [
      addNotes,
      applyNoteDragPreview,
      commitClipNotes,
      handleNoteSelection,
      noteDragRef,
      paintImperativeNoteDragPreview,
      setDraggingNoteIds,
      suppressGridClickRef,
    ],
  );

  const finishNoteDragRef = useRef(finishNoteDrag);
  const queueNoteDragPreviewRef = useRef(queueNoteDragPreview);
  useLayoutEffect(() => {
    finishNoteDragRef.current = finishNoteDrag;
    queueNoteDragPreviewRef.current = queueNoteDragPreview;
  });

  useEffect(() => {
    return () => {
      const drag = noteDragRefTyped.current;
      if (drag) {
        if (drag.movePreviewRafId !== null) {
          window.cancelAnimationFrame(drag.movePreviewRafId);
        }
        drag.unbindWindowListeners?.();
        drag.unbindWindowListeners = null;
        clearActiveClipDragCursor();
        noteDragRefTyped.current = null;
      }
    };
  }, [noteDragRef]);

  const handleNotePointerDown = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>, noteId: string) => {
      const clip = latest.current.selectedClip;
      const previewClip = latest.current.isPreviewClip;
      const lockedClip = latest.current.isLockedClip;
      const noteIds = latest.current.selectedNoteIds;
      const currentProject = latest.current.project;

      if (!clip || previewClip || event.button !== 0) return;
      event.stopPropagation();
      event.preventDefault();

      if (lockedClip) {
        latest.current.handleNoteSelection(noteId, event.metaKey || event.ctrlKey);
        const lockedNote = clip.notes.find((note) => note.id === noteId);
        if (lockedNote && latest.current.auditionNoteOn) {
          void latest.current.auditionNoteOn(
            lockedNote.pitch,
            lockedNote.velocity,
          );
          const pointerId = event.pointerId;
          const releaseOnPointerEnd = (pointerEvent: PointerEvent) => {
            if (pointerEvent.pointerId !== pointerId) return;
            latest.current.auditionNoteOff?.(lockedNote.pitch);
            window.removeEventListener("pointerup", releaseOnPointerEnd);
            window.removeEventListener("pointercancel", releaseOnPointerEnd);
          };
          window.addEventListener("pointerup", releaseOnPointerEnd);
          window.addEventListener("pointercancel", releaseOnPointerEnd);
        }
        return;
      }

      const auditionNote = clip.notes.find((note) => note.id === noteId);
      if (auditionNote && latest.current.auditionNoteOn) {
        void latest.current.auditionNoteOn(auditionNote.pitch, auditionNote.velocity);
      }

      const isSelected = noteIds.includes(noteId);
      const additive = event.metaKey || event.ctrlKey;
      const nextSelectedIds = isSelected
        ? noteIds
        : additive
          ? [...noteIds, noteId]
          : [noteId];
      if (!isSelected) {
        latest.current.dispatch({
          type: "SET_SELECTION",
          selection: { ...currentProject.selection, noteIds: nextSelectedIds },
        });
      }

      const noteRect = event.currentTarget.getBoundingClientRect();
      const mode = hitTestNoteEdge(
        event.clientX - noteRect.left,
        noteRect.width,
      );

      const dragState: NoteDragState = {
        mode,
        noteId,
        selectedIds: nextSelectedIds,
        startNotes: clip.notes,
        startClientX: event.clientX,
        startClientY: event.clientY,
        additive,
        wasSelected: isSelected,
        didDrag: false,
        copies: false,
        ignoresGrid: false,
        pointerId: event.pointerId,
        previewNotes: null,
        pendingMoveClient: null,
        movePreviewRafId: null,
        lastClientX: event.clientX,
        lastClientY: event.clientY,
        auditionedPitch: auditionNote?.pitch ?? null,
        unbindWindowListeners: null,
      };

      const noteElement = event.currentTarget;
      const readHeldKeys = ({ altKey, metaKey, ctrlKey }: PointerEvent | KeyboardEvent) => {
        dragState.ignoresGrid = metaKey || ctrlKey;
        const copies = altKey && dragState.mode === "move";
        if (copies === dragState.copies) return;
        dragState.copies = copies;
        if (copies) applyActiveClipDragCursor("copy", noteElement);
        else clearActiveClipDragCursor();
        setNotesLeftInPlace(
          copies ? getSelectedNotes(dragState.startNotes, dragState.selectedIds) : [],
        );
      };

      const windowHandlers: WindowPointerListenerHandlers = {
        move: (pointerEvent: PointerEvent) => {
          if (
            noteDragRefTyped.current?.pointerId !== pointerEvent.pointerId ||
            !latest.current.selectedClip
          ) {
            return;
          }

          const activeDrag = noteDragRefTyped.current;
          const deltaXPx = pointerEvent.clientX - activeDrag.startClientX;
          const deltaYPx = pointerEvent.clientY - activeDrag.startClientY;
          if (
            !activeDrag.didDrag &&
            hasExceededDragThreshold(deltaXPx, deltaYPx)
          ) {
            activeDrag.didDrag = true;
          }
          if (!activeDrag.didDrag) return;
          readHeldKeys(pointerEvent);

          queueNoteDragPreviewRef.current(
            activeDrag,
            pointerEvent.clientX,
            pointerEvent.clientY,
          );
        },
        up: (pointerEvent: PointerEvent) => {
          if (dragState.didDrag) readHeldKeys(pointerEvent);
          finishNoteDragRef.current(
            pointerEvent.pointerId,
            true,
            pointerEvent.clientX,
            pointerEvent.clientY,
          );
        },
        cancel: (pointerEvent: PointerEvent) => {
          finishNoteDragRef.current(pointerEvent.pointerId, false);
        },
        /** Escape puts everything back. Other keys change what the drag does. */
        key: (keyEvent: KeyboardEvent) => {
          if (!dragState.didDrag) return;
          if (keyEvent.key === "Escape") {
            keyEvent.preventDefault();
            keyEvent.stopImmediatePropagation();
            finishNoteDragRef.current(dragState.pointerId, false);
            return;
          }
          readHeldKeys(keyEvent);
          const { clientX, clientY } = dragState.pendingMoveClient ?? {
            clientX: dragState.lastClientX,
            clientY: dragState.lastClientY,
          };
          queueNoteDragPreviewRef.current(dragState, clientX, clientY);
        },
      };

      noteDragRefTyped.current = dragState;
      latest.current.setDraggingNoteIds(nextSelectedIds);
      noteElement.setPointerCapture(event.pointerId);
      dragState.unbindWindowListeners = bindWindowPointerListeners(windowHandlers);
    },
    [noteDragRef],
  );

  return {
    handleNotePointerDown,
    notesLeftInPlace,
    noteElementsByIdRef,
    bindNoteElement,
  };
}
