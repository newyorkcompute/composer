"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import {
  applyMarqueeSelection,
  clientPointToGridContent,
  getNotesInMarquee,
  hasExceededDragThreshold,
  normalizeContentRect,
  type ContentRect,
} from "@/lib/editor/piano-roll-note-edit";
import type { MidiClip, Project, StoreAction } from "@/lib/project";

type SelectedClipRef = RefObject<MidiClip | null>;
type NumericRef = RefObject<number>;
type BooleanRef = RefObject<boolean>;

type MarqueeDragState = {
  startX: number;
  startY: number;
  startClientX: number;
  startClientY: number;
  pointerId: number;
  didMarquee: boolean;
  additive: boolean;
  preSelection: readonly string[];
  previewNoteIds: readonly string[];
  pendingClient: { clientX: number; clientY: number } | null;
  rafId: number | null;
  windowHandlers: {
    move: (event: PointerEvent) => void;
    up: (event: PointerEvent) => void;
    cancel: (event: PointerEvent) => void;
  };
};

export type UsePianoRollMarqueeOptions = {
  gridContentRef: RefObject<HTMLDivElement | null>;
  noteDragRef: RefObject<unknown | null>;
  suppressGridClickRef: RefObject<boolean>;
  selectedClipRef: SelectedClipRef;
  isPreviewClipRef: BooleanRef;
  project: Project;
  dispatch: (action: StoreAction) => void;
  selectedNoteIds: readonly string[];
  contentWidthRef: NumericRef;
  rollHeightRef: NumericRef;
  pixelsPerBeat: number;
  rowHeight: number;
  updateGridPointerRef: RefObject<(clientX: number, clientY: number) => void>;
};

export function usePianoRollMarquee({
  gridContentRef,
  noteDragRef,
  suppressGridClickRef,
  selectedClipRef,
  isPreviewClipRef,
  project,
  dispatch,
  selectedNoteIds,
  contentWidthRef,
  rollHeightRef,
  pixelsPerBeat,
  rowHeight,
  updateGridPointerRef,
}: UsePianoRollMarqueeOptions) {
  const marqueeDragRef = useRef<MarqueeDragState | null>(null);
  const [marqueeRect, setMarqueeRect] = useState<ContentRect | null>(null);
  const [marqueePreviewNoteIds, setMarqueePreviewNoteIds] = useState<
    readonly string[] | null
  >(null);

  const applyMarqueeAtClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      const marquee = marqueeDragRef.current;
      const grid = gridContentRef.current;
      const selectedClip = selectedClipRef.current;
      if (!marquee || !grid || !selectedClip) return;

      const rect = grid.getBoundingClientRect();
      const { x, y } = clientPointToGridContent({
        clientX,
        clientY,
        gridRect: rect,
      });
      updateGridPointerRef.current(clientX, clientY);

      const nextRect = normalizeContentRect(
        marquee.startX,
        marquee.startY,
        x,
        y,
        { width: contentWidthRef.current, height: rollHeightRef.current },
      );
      const marqueeIds = getNotesInMarquee({
        notes: selectedClip.notes,
        marquee: nextRect,
        clipStartBeat: selectedClip.startBeat,
        pixelsPerBeat,
        rowHeight,
      });
      const previewIds = applyMarqueeSelection(
        marquee.preSelection,
        marqueeIds,
        marquee.additive,
      );

      marquee.previewNoteIds = previewIds;
      setMarqueeRect(nextRect);
      setMarqueePreviewNoteIds(previewIds);
    },
    [
      contentWidthRef,
      gridContentRef,
      pixelsPerBeat,
      rollHeightRef,
      rowHeight,
      selectedClipRef,
      updateGridPointerRef,
    ],
  );

  const finishMarqueeDrag = useCallback(
    (pointerId: number, commit: boolean) => {
      const marquee = marqueeDragRef.current;
      if (!marquee || marquee.pointerId !== pointerId) return;

      if (marquee.rafId !== null) {
        window.cancelAnimationFrame(marquee.rafId);
      }

      const handlers = marquee.windowHandlers;
      window.removeEventListener("pointermove", handlers.move);
      window.removeEventListener("pointerup", handlers.up);
      window.removeEventListener("pointercancel", handlers.cancel);

      if (marquee.pendingClient) {
        applyMarqueeAtClientPoint(
          marquee.pendingClient.clientX,
          marquee.pendingClient.clientY,
        );
      }

      if (marquee.didMarquee) {
        suppressGridClickRef.current = true;
        window.setTimeout(() => {
          suppressGridClickRef.current = false;
        }, 0);
        if (commit && selectedClipRef.current && !isPreviewClipRef.current) {
          dispatch({
            type: "SET_SELECTION",
            selection: {
              ...project.selection,
              noteIds: [...marquee.previewNoteIds],
            },
          });
        }
      }

      marqueeDragRef.current = null;
      setMarqueeRect(null);
      setMarqueePreviewNoteIds(null);
    },
    [
      applyMarqueeAtClientPoint,
      dispatch,
      isPreviewClipRef,
      project.selection,
      selectedClipRef,
      suppressGridClickRef,
    ],
  );

  const handleGridPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!selectedClipRef.current || isPreviewClipRef.current || event.button !== 0) return;
      if (noteDragRef.current || marqueeDragRef.current) return;

      const rect = event.currentTarget.getBoundingClientRect();
      const { x, y } = clientPointToGridContent({
        clientX: event.clientX,
        clientY: event.clientY,
        gridRect: rect,
      });
      updateGridPointerRef.current(event.clientX, event.clientY);

      const marqueeState: MarqueeDragState = {
        startX: x,
        startY: y,
        startClientX: event.clientX,
        startClientY: event.clientY,
        pointerId: event.pointerId,
        didMarquee: false,
        additive: event.shiftKey || event.metaKey || event.ctrlKey,
        preSelection: selectedNoteIds,
        previewNoteIds: [...selectedNoteIds],
        pendingClient: null,
        rafId: null,
        windowHandlers: {
          move: () => {},
          up: () => {},
          cancel: () => {},
        },
      };

      marqueeState.windowHandlers = {
        move: (pointerEvent: PointerEvent) => {
          const activeMarquee = marqueeDragRef.current;
          if (
            !activeMarquee ||
            activeMarquee.pointerId !== pointerEvent.pointerId
          ) {
            return;
          }

          const deltaXPx = pointerEvent.clientX - activeMarquee.startClientX;
          const deltaYPx = pointerEvent.clientY - activeMarquee.startClientY;
          if (
            !activeMarquee.didMarquee &&
            hasExceededDragThreshold(deltaXPx, deltaYPx)
          ) {
            activeMarquee.didMarquee = true;
          }
          if (!activeMarquee.didMarquee) return;

          activeMarquee.pendingClient = {
            clientX: pointerEvent.clientX,
            clientY: pointerEvent.clientY,
          };
          if (activeMarquee.rafId !== null) return;

          activeMarquee.rafId = window.requestAnimationFrame(() => {
            const current = marqueeDragRef.current;
            if (!current) return;
            current.rafId = null;
            if (!current.pendingClient) return;
            const pending = current.pendingClient;
            current.pendingClient = null;
            applyMarqueeAtClientPoint(pending.clientX, pending.clientY);
          });
        },
        up: (pointerEvent: PointerEvent) => {
          finishMarqueeDrag(pointerEvent.pointerId, true);
        },
        cancel: (pointerEvent: PointerEvent) => {
          finishMarqueeDrag(pointerEvent.pointerId, false);
        },
      };

      marqueeDragRef.current = marqueeState;
      event.currentTarget.setPointerCapture(event.pointerId);
      window.addEventListener("pointermove", marqueeState.windowHandlers.move);
      window.addEventListener("pointerup", marqueeState.windowHandlers.up);
      window.addEventListener(
        "pointercancel",
        marqueeState.windowHandlers.cancel,
      );
    },
    [
      applyMarqueeAtClientPoint,
      finishMarqueeDrag,
      isPreviewClipRef,
      noteDragRef,
      selectedClipRef,
      selectedNoteIds,
      updateGridPointerRef,
    ],
  );

  useEffect(() => {
    return () => {
      const marquee = marqueeDragRef.current;
      if (!marquee) return;

      if (marquee.rafId !== null) {
        window.cancelAnimationFrame(marquee.rafId);
      }
      window.removeEventListener("pointermove", marquee.windowHandlers.move);
      window.removeEventListener("pointerup", marquee.windowHandlers.up);
      window.removeEventListener("pointercancel", marquee.windowHandlers.cancel);
      marqueeDragRef.current = null;
    };
  }, []);

  return {
    marqueeDragRef,
    marqueeRect,
    marqueePreviewNoteIds,
    handleGridPointerDown,
  };
}
