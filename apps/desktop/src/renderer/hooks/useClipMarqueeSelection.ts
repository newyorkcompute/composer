"use client";

import {
  useCallback,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import {
  getClipsInMarquee,
  normalizeBeatInterval,
  type ClipGroupItem,
} from "@composer/song/clip-edit";
import {
  applyMarqueeClipSelection,
  normalizeMarqueeRect,
  type MarqueeRect,
} from "@/lib/editor/clip-lane-selection";
import { arrangementRows } from "@/lib/editor/arrangement-rows";
import { createEdgeAutoScroll, type EdgeAutoScroll } from "@/lib/editor/edge-auto-scroll";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import { pointerXToContentPx, pxToBeat } from "@/lib/editor/zoom";
import {
  isPreviewOnlyClip,
  type ClipId,
  type Project,
  type ProjectStore,
  type TrackId,
} from "@composer/song";
import { useRafCoalescedWindowPointerSession } from "@/hooks/useRafCoalescedWindowPointerSession";

type MarqueeDragState = {
  pointerId: number;
  /** From the corner of the clip area, so that it stays in place while the view scrolls. */
  startX: number;
  startY: number;
  additive: boolean;
  preSelection: readonly ClipId[];
  previewClipIds: ClipId[];
  edgeScroll: EdgeAutoScroll | null;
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
  const beginWindowPointerSession = useRafCoalescedWindowPointerSession();

  const clearMarqueeState = useCallback(() => {
    marqueeDragRef.current?.edgeScroll?.stop();
    marqueeDragRef.current = null;
    setMarqueeRect(null);
    setMarqueePreviewClipIds(null);
  }, []);

  const applyMarqueeAtClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      const marquee = marqueeDragRef.current;
      const area = clipAreaRef.current;
      if (!marquee || !area) return;

      const rect = area.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const { startX, startY } = marquee;

      const nextRect = normalizeMarqueeRect(startX, startY, x, y, {
        width: rect.width,
        height: rect.height,
      });

      const startBeat = pxToBeat(Math.min(startX, x), pixelsPerBeatRef.current);
      const endBeat = pxToBeat(Math.max(startX, x), pixelsPerBeatRef.current);
      const startRow = Math.max(0, Math.floor(Math.min(startY, y) / trackRowHeightRef.current));
      const endRow = Math.floor(Math.max(startY, y) / trackRowHeightRef.current);
      const trackIds = new Set(
        arrangementRows(projectRef.current)
          .slice(startRow, endRow + 1)
          .map((row) => (row.kind === "track" ? row.track.id : null)),
      );

      const hits: string[] = [];
      for (const item of getClipsInMarquee(
        clipGroupItems,
        normalizeBeatInterval(startBeat, endBeat),
        trackIds,
      )) {
        if (isPreviewOnlyClip(storeRef.current, item.trackId, item.clip.id)) {
          continue;
        }
        hits.push(item.clip.id);
      }

      const previewIds = applyMarqueeClipSelection(
        marquee.preSelection,
        hits,
        marquee.additive,
      );

      marquee.previewClipIds = previewIds;
      setMarqueeRect(nextRect);
      setMarqueePreviewClipIds(previewIds);
    },
    [clipAreaRef, clipGroupItems, pixelsPerBeatRef, projectRef, storeRef, trackRowHeightRef],
  );

  const resolveTrackIndexFromClientY = useCallback(
    (clientY: number): number | null => {
      const area = clipAreaRef.current;
      if (!area) return null;
      const rect = area.getBoundingClientRect();
      const y = clientY - rect.top;
      if (y < 0) return null;
      const row = arrangementRows(projectRef.current)[Math.floor(y / trackRowHeightRef.current)];
      return row?.kind === "track" ? row.trackIndex : null;
    },
    [clipAreaRef, projectRef, trackRowHeightRef],
  );

  /** Pass no track for empty space that belongs to none: a drag draws a box, a click does nothing. */
  const beginMarquee = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>, trackId: TrackId | null) => {
      const area = clipAreaRef.current;
      if (!area || event.button !== 0 || clipDragRef.current || marqueeDragRef.current) return;

      setActiveEditingSurface("arrangement");

      const areaRect = area.getBoundingClientRect();
      const timeline = area.closest<HTMLElement>(".editor-clip-scroll-wrap");
      let pointer = { clientX: event.clientX, clientY: event.clientY };
      const marqueeState: MarqueeDragState = {
        pointerId: event.pointerId,
        startX: pointerXToContentPx(event.clientX, areaRect.left),
        startY: event.clientY - areaRect.top,
        additive: event.shiftKey || event.metaKey || event.ctrlKey,
        preSelection: projectRef.current.selection.clipIds,
        previewClipIds: [...projectRef.current.selection.clipIds],
        edgeScroll:
          timeline &&
          createEdgeAutoScroll(timeline, {
            vertical: true,
            onScroll: () => applyMarqueeAtClientPoint(pointer.clientX, pointer.clientY),
          }),
      };

      marqueeDragRef.current = marqueeState;

      beginWindowPointerSession({
        pointerId: event.pointerId,
        startClient: pointer,
        captureTarget: event.currentTarget,
        onMoveCoalesced: (client) => {
          pointer = client;
          marqueeState.edgeScroll?.update(client);
          applyMarqueeAtClientPoint(client.clientX, client.clientY);
        },
        onUp: (_client, ctx) => {
          const active = marqueeDragRef.current;
          if (!active) return;

          if (!ctx.didExceedThreshold && !suppressLaneClickRef.current && trackId !== null) {
            handleLaneClick(pxToBeat(active.startX, pixelsPerBeatRef.current), trackId);
          }

          if (ctx.didExceedThreshold) {
            suppressLaneClickRef.current = true;
            window.setTimeout(() => {
              suppressLaneClickRef.current = false;
            }, 0);
            setClipIdsSelection(active.previewClipIds);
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
      clipAreaRef,
      clipDragRef,
      handleLaneClick,
      pixelsPerBeatRef,
      projectRef,
      setClipIdsSelection,
      suppressLaneClickRef,
    ],
  );

  const handleRowPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>, trackId: TrackId | null) => {
      if (event.target === event.currentTarget) beginMarquee(event, trackId);
    },
    [beginMarquee],
  );

  const handleSpacerPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const trackIndex = resolveTrackIndexFromClientY(event.clientY);
      const track = trackIndex === null ? undefined : projectRef.current.tracks[trackIndex];
      handleRowPointerDown(event, track?.id ?? null);
    },
    [handleRowPointerDown, projectRef, resolveTrackIndexFromClientY],
  );

  /** The space below the tracks and after the end of the song. */
  const handleBackgroundPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.target === event.currentTarget || event.target === clipAreaRef.current) {
        beginMarquee(event, null);
      }
    },
    [beginMarquee, clipAreaRef],
  );

  return {
    marqueeDragRef,
    marqueeRect,
    marqueePreviewClipIds,
    handleRowPointerDown,
    handleSpacerPointerDown,
    handleBackgroundPointerDown,
    resolveTrackIndexFromClientY,
  };
}
