"use client";

import { useCallback, useEffect, useRef, type RefObject, useLayoutEffect } from "react";
import {
  buildNoteDragPreviewAtClient,
  clipBoundsFromClip,
  hasExceededDragThreshold,
  hitTestNoteEdge,
  isNoOpNoteEdit,
  type NoteDragMode,
} from "@/lib/editor/piano-roll-note-edit";
import { resolveClipDragFlushClient } from "@/lib/editor/clip-drag-flush";
import { bindWindowPointerListeners } from "@/lib/editor/window-pointer-session";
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
  pointerId: number;
  previewNotes: readonly MidiNote[] | null;
  pendingMoveClient: { clientX: number; clientY: number } | null;
  movePreviewRafId: number | null;
  lastClientX: number;
  /** Pitch currently sounding from drag audition; released on finish. */
  auditionedPitch: number | null;
  windowHandlers: {
    move: (event: PointerEvent) => void;
    up: (event: PointerEvent) => void;
    cancel: (event: PointerEvent) => void;
  };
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

  const selectedClipRef = useRef(selectedClip);
  useLayoutEffect(() => {
    selectedClipRef.current = selectedClip;
  });
  const isPreviewClipRef = useRef(isPreviewClip);
  useLayoutEffect(() => {
    isPreviewClipRef.current = isPreviewClip;
  });
  const isLockedClipRef = useRef(isLockedClip);
  useLayoutEffect(() => {
    isLockedClipRef.current = isLockedClip;
  });
  const selectedNoteIdsRef = useRef(selectedNoteIds);
  useLayoutEffect(() => {
    selectedNoteIdsRef.current = selectedNoteIds;
  });
  const projectRef = useRef(project);
  useLayoutEffect(() => {
    projectRef.current = project;
  });
  const dispatchRef = useRef(dispatch);
  useLayoutEffect(() => {
    dispatchRef.current = dispatch;
  });
  const handleNoteSelectionRef = useRef(handleNoteSelection);
  useLayoutEffect(() => {
    handleNoteSelectionRef.current = handleNoteSelection;
  });
  const setDraggingNoteIdsRef = useRef(setDraggingNoteIds);
  useLayoutEffect(() => {
    setDraggingNoteIdsRef.current = setDraggingNoteIds;
  });
  const auditionNoteOnRef = useRef(auditionNoteOn);
  useLayoutEffect(() => {
    auditionNoteOnRef.current = auditionNoteOn;
  });
  const auditionNoteOffRef = useRef(auditionNoteOff);
  useLayoutEffect(() => {
    auditionNoteOffRef.current = auditionNoteOff;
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
      drag.auditionedPitch = syncNoteDragPitchAudition({
        mode: drag.mode,
        grabbedNoteId: drag.noteId,
        previewNotes: nextNotes,
        auditionedPitch: drag.auditionedPitch,
        auditionNoteOn: auditionNoteOnRef.current,
        auditionNoteOff: auditionNoteOffRef.current,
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
      } else if (!drag.additive || drag.wasSelected) {
        handleNoteSelection(drag.noteId, drag.additive);
      }

      if (drag.auditionedPitch !== null) {
        auditionNoteOffRef.current?.(drag.auditionedPitch);
        drag.auditionedPitch = null;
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

  const finishNoteDragRef = useRef(finishNoteDrag);
  useLayoutEffect(() => {
    finishNoteDragRef.current = finishNoteDrag;
  });
  const queueNoteDragPreviewRef = useRef(queueNoteDragPreview);
  useLayoutEffect(() => {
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
        noteDragRefTyped.current = null;
      }
    };
  }, [noteDragRef]);

  const handleNotePointerDown = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>, noteId: string) => {
      const clip = selectedClipRef.current;
      const previewClip = isPreviewClipRef.current;
      const lockedClip = isLockedClipRef.current;
      const noteIds = selectedNoteIdsRef.current;
      const currentProject = projectRef.current;

      if (!clip || previewClip || event.button !== 0) return;
      event.stopPropagation();
      event.preventDefault();

      if (lockedClip) {
        handleNoteSelectionRef.current(noteId, event.metaKey || event.ctrlKey);
        const lockedNote = clip.notes.find((note) => note.id === noteId);
        if (lockedNote && auditionNoteOnRef.current) {
          void auditionNoteOnRef.current(
            lockedNote.pitch,
            lockedNote.velocity,
          );
          const pointerId = event.pointerId;
          const releaseOnPointerEnd = (pointerEvent: PointerEvent) => {
            if (pointerEvent.pointerId !== pointerId) return;
            auditionNoteOffRef.current?.(lockedNote.pitch);
            window.removeEventListener("pointerup", releaseOnPointerEnd);
            window.removeEventListener("pointercancel", releaseOnPointerEnd);
          };
          window.addEventListener("pointerup", releaseOnPointerEnd);
          window.addEventListener("pointercancel", releaseOnPointerEnd);
        }
        return;
      }

      const auditionNote = clip.notes.find((note) => note.id === noteId);
      if (auditionNote && auditionNoteOnRef.current) {
        void auditionNoteOnRef.current(auditionNote.pitch, auditionNote.velocity);
      }

      const isSelected = noteIds.includes(noteId);
      const additive = event.metaKey || event.ctrlKey;
      const nextSelectedIds = isSelected
        ? noteIds
        : additive
          ? [...noteIds, noteId]
          : [noteId];
      if (!isSelected) {
        dispatchRef.current({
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
        pointerId: event.pointerId,
        previewNotes: null,
        pendingMoveClient: null,
        movePreviewRafId: null,
        lastClientX: event.clientX,
        auditionedPitch: auditionNote?.pitch ?? null,
        windowHandlers: {
          move: () => {},
          up: () => {},
          cancel: () => {},
        },
        unbindWindowListeners: null,
      };

      dragState.windowHandlers = {
        move: (pointerEvent: PointerEvent) => {
          if (
            noteDragRefTyped.current?.pointerId !== pointerEvent.pointerId ||
            !selectedClipRef.current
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

          queueNoteDragPreviewRef.current(
            activeDrag,
            pointerEvent.clientX,
            pointerEvent.clientY,
          );
        },
        up: (pointerEvent: PointerEvent) => {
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
      };

      noteDragRefTyped.current = dragState;
      setDraggingNoteIdsRef.current(nextSelectedIds);
      event.currentTarget.setPointerCapture(event.pointerId);
      dragState.unbindWindowListeners = bindWindowPointerListeners(
        dragState.windowHandlers,
      );
    },
    [noteDragRef],
  );

  return {
    handleNotePointerDown,
    noteElementsByIdRef,
    bindNoteElement,
  };
}
