"use client";

import {
  useCallback,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import {
  applyMarqueeSelection,
  clientPointToGridContent,
  getNotesInMarquee,
  normalizeContentRect,
  type ContentRect,
} from "@/lib/editor/piano-roll-note-edit";
import type { MidiClip, Project, StoreAction } from "@composer/song";
import { useRafCoalescedWindowPointerSession } from "@/hooks/useRafCoalescedWindowPointerSession";

type SelectedClipRef = RefObject<MidiClip | null>;
type NumericRef = RefObject<number>;
type BooleanRef = RefObject<boolean>;

type MarqueeDragState = {
  startX: number;
  startY: number;
  startClientX: number;
  startClientY: number;
  pointerId: number;
  additive: boolean;
  preSelection: readonly string[];
  previewNoteIds: readonly string[];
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
  const beginWindowPointerSession = useRafCoalescedWindowPointerSession();

  const clearMarqueeState = useCallback(() => {
    marqueeDragRef.current = null;
    setMarqueeRect(null);
    setMarqueePreviewNoteIds(null);
  }, []);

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
        additive: event.shiftKey || event.metaKey || event.ctrlKey,
        preSelection: selectedNoteIds,
        previewNoteIds: [...selectedNoteIds],
      };

      marqueeDragRef.current = marqueeState;

      beginWindowPointerSession({
        pointerId: event.pointerId,
        startClient: { clientX: event.clientX, clientY: event.clientY },
        captureTarget: event.currentTarget,
        onMoveCoalesced: (client) => {
          applyMarqueeAtClientPoint(client.clientX, client.clientY);
        },
        onUp: (_client, ctx) => {
          const active = marqueeDragRef.current;
          if (!active) return;

          if (ctx.didExceedThreshold) {
            suppressGridClickRef.current = true;
            window.setTimeout(() => {
              suppressGridClickRef.current = false;
            }, 0);
            if (selectedClipRef.current && !isPreviewClipRef.current) {
              dispatch({
                type: "SET_SELECTION",
                selection: {
                  ...project.selection,
                  noteIds: [...active.previewNoteIds],
                },
              });
            }
          }

          clearMarqueeState();
        },
        onCancel: () => {
          clearMarqueeState();
        },
      });
    },
    [
      applyMarqueeAtClientPoint,
      beginWindowPointerSession,
      clearMarqueeState,
      dispatch,
      isPreviewClipRef,
      noteDragRef,
      project.selection,
      selectedClipRef,
      selectedNoteIds,
      suppressGridClickRef,
      updateGridPointerRef,
    ],
  );

  return {
    marqueeDragRef,
    marqueeRect,
    marqueePreviewNoteIds,
    handleGridPointerDown,
  };
}
