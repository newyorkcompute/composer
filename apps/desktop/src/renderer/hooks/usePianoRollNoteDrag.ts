"use client";

import {
  useCallback,
  useEffect,
  useRef,
  type RefObject,
} from "react";
import {
  buildNoteDragPreviewAtClient,
  clipBoundsFromClip,
  hasExceededDragThreshold,
  hitTestNoteEdge,
  isNoOpNoteEdit,
  type NoteDragMode,
} from "@/lib/editor/piano-roll-note-edit";
import { resolveClipDragFlushClient } from "@/lib/editor/clip-drag-flush";
import { paintNoteDragPreviewStyles } from "@/lib/editor/piano-roll-drag-preview";
import type { MidiClip, MidiNote, Project, StoreAction } from "@/lib/project";

type NoteDragState = {
  mode: NoteDragMode;
  noteId: string;
  selectedIds: readonly string[];
  startNotes: readonly MidiNote[];
  startClientX: number;
  startClientY: number;
  additive: boolean;
  didDrag: boolean;
  pointerId: number;
  previewNotes: readonly MidiNote[] | null;
  pendingMoveClient: { clientX: number; clientY: number } | null;
  movePreviewRafId: number | null;
  lastClientX: number;
  windowHandlers: {
    move: (event: PointerEvent) => void;
    up: (event: PointerEvent) => void;
    cancel: (event: PointerEvent) => void;
  };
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
  commitClipNotes: (notes: readonly MidiNote[]) => void;
  handleNoteSelection: (noteId: string, additive: boolean) => void;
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
  commitClipNotes,
  handleNoteSelection,
}: UsePianoRollNoteDragOptions) {
  const noteDragRefTyped = noteDragRef as RefObject<NoteDragState | null>;
  const noteElementsByIdRef = useRef(new Map<string, HTMLElement>());
  const noteElementCallbacksRef = useRef(
    new Map<string, (element: HTMLElement | null) => void>(),
  );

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
        snapBeats,
      });
      drag.previewNotes = nextNotes;
      paintImperativeNoteDragPreview(nextNotes, drag.selectedIds);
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

      const handlers = drag.windowHandlers;
      window.removeEventListener("pointermove", handlers.move);
      window.removeEventListener("pointerup", handlers.up);
      window.removeEventListener("pointercancel", handlers.cancel);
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
          drag.startClientY,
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
          commitClipNotes(drag.previewNotes);
        } else {
          paintImperativeNoteDragPreview(drag.startNotes, drag.selectedIds);
        }
      } else if (!drag.didDrag) {
        handleNoteSelection(drag.noteId, drag.additive);
      }

      noteDragRefTyped.current = null;
      setDraggingNoteIds(null);
    },
    [
      applyNoteDragPreview,
      commitClipNotes,
      handleNoteSelection,
      noteDragRef,
      paintImperativeNoteDragPreview,
      setDraggingNoteIds,
      suppressGridClickRef,
    ],
  );

  useEffect(() => {
    return () => {
      const drag = noteDragRefTyped.current;
      if (drag) {
        if (drag.movePreviewRafId !== null) {
          window.cancelAnimationFrame(drag.movePreviewRafId);
        }
        window.removeEventListener("pointermove", drag.windowHandlers.move);
        window.removeEventListener("pointerup", drag.windowHandlers.up);
        window.removeEventListener("pointercancel", drag.windowHandlers.cancel);
        noteDragRefTyped.current = null;
      }
    };
  }, [noteDragRef]);

  const handleNotePointerDown = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>, noteId: string) => {
      if (!selectedClip || isPreviewClip || event.button !== 0) return;
      event.stopPropagation();
      event.preventDefault();

      if (isLockedClip) {
        handleNoteSelection(noteId, event.metaKey || event.ctrlKey);
        return;
      }

      const isSelected = selectedNoteIds.includes(noteId);
      const nextSelectedIds = isSelected ? selectedNoteIds : [noteId];
      if (!isSelected) {
        dispatch({
          type: "SET_SELECTION",
          selection: { ...project.selection, noteIds: [noteId] },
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
        startNotes: selectedClip.notes,
        startClientX: event.clientX,
        startClientY: event.clientY,
        additive: event.metaKey || event.ctrlKey,
        didDrag: false,
        pointerId: event.pointerId,
        previewNotes: null,
        pendingMoveClient: null,
        movePreviewRafId: null,
        lastClientX: event.clientX,
        windowHandlers: {
          move: () => {},
          up: () => {},
          cancel: () => {},
        },
      };

      dragState.windowHandlers = {
        move: (pointerEvent: PointerEvent) => {
          if (
            noteDragRefTyped.current?.pointerId !== pointerEvent.pointerId ||
            !selectedClip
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

          queueNoteDragPreview(
            activeDrag,
            pointerEvent.clientX,
            pointerEvent.clientY,
          );
        },
        up: (pointerEvent: PointerEvent) => {
          finishNoteDrag(
            pointerEvent.pointerId,
            true,
            pointerEvent.clientX,
            pointerEvent.clientY,
          );
        },
        cancel: (pointerEvent: PointerEvent) => {
          finishNoteDrag(pointerEvent.pointerId, false);
        },
      };

      noteDragRefTyped.current = dragState;
      setDraggingNoteIds(nextSelectedIds);
      event.currentTarget.setPointerCapture(event.pointerId);
      window.addEventListener("pointermove", dragState.windowHandlers.move);
      window.addEventListener("pointerup", dragState.windowHandlers.up);
      window.addEventListener("pointercancel", dragState.windowHandlers.cancel);
    },
    [
      dispatch,
      finishNoteDrag,
      handleNoteSelection,
      isLockedClip,
      isPreviewClip,
      noteDragRef,
      project.selection,
      queueNoteDragPreview,
      selectedClip,
      selectedNoteIds,
      setDraggingNoteIds,
    ],
  );

  return {
    handleNotePointerDown,
    noteElementsByIdRef,
    bindNoteElement,
  };
}
