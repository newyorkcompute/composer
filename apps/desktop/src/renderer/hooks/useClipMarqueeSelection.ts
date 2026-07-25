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
  getClipsInMarquee,
  normalizeBeatInterval,
  normalizeTrackIndexInterval,
  type ClipGroupItem,
} from "@/lib/editor/clip-edit";
import {
  applyMarqueeClipSelection,
  normalizeMarqueeRect,
  type MarqueeRect,
} from "@/lib/editor/clip-lane-selection";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import { hasExceededDragThreshold } from "@/lib/editor/piano-roll-note-edit";
import { pointerXToContentPx, pxToBeat } from "@/lib/editor/zoom";
import {
  isPreviewOnlyClip,
  type ClipId,
  type Project,
  type ProjectStore,
  type TrackId,
} from "@/lib/project";

type MarqueeDragState = {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startBeat: number;
  startTrackIndex: number;
  didMarquee: boolean;
  additive: boolean;
  preSelection: readonly ClipId[];
  previewClipIds: ClipId[];
  pendingClient: { clientX: number; clientY: number } | null;
  rafId: number | null;
  windowHandlers: {
    move: (event: PointerEvent) => void;
    up: (event: PointerEvent) => void;
    cancel: (event: PointerEvent) => void;
  };
};

export type UseClipMarqueeSelectionOptions = {
  clipAreaRef: RefObject<HTMLDivElement | null>;
  clipDragRef: RefObject<unknown | null>;
  suppressLaneClickRef: RefObject<boolean>;
  clipGroupItems: readonly ClipGroupItem[];
  projectRef: RefObject<Project>;
  storeRef: RefObject<ProjectStore>;
  pixelsPerBeatRef: RefObject<number>;
  trackRowHeightRef: RefObject<number>;
  setClipIdsSelection: (clipIds: readonly ClipId[]) => void;
  handleLaneClick: (beat: number, trackId: TrackId) => void;
};

export function useClipMarqueeSelection({
  clipAreaRef,
  clipDragRef,
  suppressLaneClickRef,
  clipGroupItems,
  projectRef,
  storeRef,
  pixelsPerBeatRef,
  trackRowHeightRef,
  setClipIdsSelection,
  handleLaneClick,
}: UseClipMarqueeSelectionOptions) {
  const marqueeDragRef = useRef<MarqueeDragState | null>(null);
  const [marqueeRect, setMarqueeRect] = useState<MarqueeRect | null>(null);
  const [marqueePreviewClipIds, setMarqueePreviewClipIds] = useState<
    readonly ClipId[] | null
  >(null);

  const applyMarqueeAtClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      const marquee = marqueeDragRef.current;
      const area = clipAreaRef.current;
      if (!marquee || !area) return;

      const rect = area.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const startX = marquee.startClientX - rect.left;
      const startY = marquee.startClientY - rect.top;

      const nextRect = normalizeMarqueeRect(startX, startY, x, y, {
        width: rect.width,
        height: rect.height,
      });

      const startBeat = pxToBeat(Math.min(startX, x), pixelsPerBeatRef.current);
      const endBeat = pxToBeat(Math.max(startX, x), pixelsPerBeatRef.current);
      const startTrackIndex = Math.floor(Math.min(startY, y) / trackRowHeightRef.current);
      const endTrackIndex = Math.floor(Math.max(startY, y) / trackRowHeightRef.current);

      const hits = getClipsInMarquee(
        clipGroupItems,
        normalizeBeatInterval(startBeat, endBeat),
        normalizeTrackIndexInterval(startTrackIndex, endTrackIndex),
      )
        .filter(
          (item) =>
            !isPreviewOnlyClip(storeRef.current, item.trackId, item.clip.id),
        )
        .map((item) => item.clip.id);

      const previewIds = applyMarqueeClipSelection(
        marquee.preSelection,
        hits,
        marquee.additive,
      );

      marquee.previewClipIds = previewIds;
      setMarqueeRect(nextRect);
      setMarqueePreviewClipIds(previewIds);
    },
    [clipAreaRef, clipGroupItems, pixelsPerBeatRef, storeRef, trackRowHeightRef],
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
        suppressLaneClickRef.current = true;
        window.setTimeout(() => {
          suppressLaneClickRef.current = false;
        }, 0);
        if (commit) {
          setClipIdsSelection(marquee.previewClipIds);
        }
      }

      marqueeDragRef.current = null;
      setMarqueeRect(null);
      setMarqueePreviewClipIds(null);
    },
    [applyMarqueeAtClientPoint, setClipIdsSelection, suppressLaneClickRef],
  );

  const resolveTrackIndexFromClientY = useCallback(
    (clientY: number): number | null => {
      const area = clipAreaRef.current;
      if (!area) return null;
      const rect = area.getBoundingClientRect();
      const y = clientY - rect.top;
      if (y < 0) return null;
      const index = Math.floor(y / trackRowHeightRef.current);
      if (index < 0 || index >= projectRef.current.tracks.length) return null;
      return index;
    },
    [clipAreaRef, projectRef, trackRowHeightRef],
  );

  const handleRowPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>, trackIndex: number, trackId: TrackId) => {
      if (event.button !== 0 || clipDragRef.current || marqueeDragRef.current) return;
      if (event.target !== event.currentTarget) return;

      setActiveEditingSurface("arrangement");

      const marqueeState: MarqueeDragState = {
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startBeat: pxToBeat(
          pointerXToContentPx(event.clientX, event.currentTarget.getBoundingClientRect().left),
          pixelsPerBeatRef.current,
        ),
        startTrackIndex: trackIndex,
        didMarquee: false,
        additive: event.shiftKey || event.metaKey || event.ctrlKey,
        preSelection: projectRef.current.selection.clipIds,
        previewClipIds: [...projectRef.current.selection.clipIds],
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
          const active = marqueeDragRef.current;
          if (!active || active.pointerId !== pointerEvent.pointerId) return;

          const deltaXPx = pointerEvent.clientX - active.startClientX;
          const deltaYPx = pointerEvent.clientY - active.startClientY;
          if (!active.didMarquee && hasExceededDragThreshold(deltaXPx, deltaYPx)) {
            active.didMarquee = true;
          }
          if (!active.didMarquee) return;

          active.pendingClient = {
            clientX: pointerEvent.clientX,
            clientY: pointerEvent.clientY,
          };
          if (active.rafId !== null) return;

          active.rafId = window.requestAnimationFrame(() => {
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
          const active = marqueeDragRef.current;
          if (!active || active.pointerId !== pointerEvent.pointerId) return;

          if (!active.didMarquee && !suppressLaneClickRef.current) {
            handleLaneClick(active.startBeat, trackId);
          }
          finishMarqueeDrag(pointerEvent.pointerId, active.didMarquee);
        },
        cancel: (pointerEvent: PointerEvent) => {
          finishMarqueeDrag(pointerEvent.pointerId, false);
        },
      };

      marqueeDragRef.current = marqueeState;
      event.currentTarget.setPointerCapture(event.pointerId);
      window.addEventListener("pointermove", marqueeState.windowHandlers.move);
      window.addEventListener("pointerup", marqueeState.windowHandlers.up);
      window.addEventListener("pointercancel", marqueeState.windowHandlers.cancel);
    },
    [
      applyMarqueeAtClientPoint,
      clipDragRef,
      finishMarqueeDrag,
      handleLaneClick,
      pixelsPerBeatRef,
      projectRef,
      suppressLaneClickRef,
    ],
  );

  const handleSpacerPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.target !== event.currentTarget) return;
      const trackIndex = resolveTrackIndexFromClientY(event.clientY);
      if (trackIndex === null) return;
      const track = projectRef.current.tracks[trackIndex];
      if (!track) return;
      handleRowPointerDown(event, trackIndex, track.id);
    },
    [handleRowPointerDown, projectRef, resolveTrackIndexFromClientY],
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
    marqueePreviewClipIds,
    handleRowPointerDown,
    handleSpacerPointerDown,
    resolveTrackIndexFromClientY,
  };
}
