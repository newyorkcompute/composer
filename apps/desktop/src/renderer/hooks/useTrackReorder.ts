"use client";

import {
  useCallback,
  useLayoutEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { useRafCoalescedWindowPointerSession } from "@/hooks/useRafCoalescedWindowPointerSession";
import { arrangementRows, resolveTrackDrop } from "@/lib/editor/arrangement-rows";
import { resolveTrackReorderSlot } from "@/lib/editor/track-reorder";
import { trackIndexInOrder } from "@composer/song/track-order";
import {
  hideTrackReorderOverlay,
  paintTrackReorderOverlay,
  showTrackReorderOverlay,
} from "@/lib/editor/track-reorder-overlay";
import {
  clearTrackReorderPreview,
  setTrackReorderPreview,
} from "@/lib/editor/track-reorder-ui-store";
import type { Project, StoreAction, Track, TrackId } from "@composer/song";

const REORDER_DRAG_THRESHOLD_PX = 4;

type TrackDragState = {
  trackId: TrackId;
  fromIndex: number;
  fromGroupId?: string;
  startClientX: number;
  startClientY: number;
  grabOffsetY: number;
  active: boolean;
  label: string;
  accentColor: string;
};

export type UseTrackReorderOptions = {
  project: Project;
  dispatch: (action: StoreAction) => void;
  trackRowHeight: number;
  listRef: RefObject<HTMLElement | null>;
  resolveAccentColor: (trackId: TrackId) => string;
  scrollSelector?: string;
  disabled?: boolean;
};

export function useTrackReorder({
  project,
  dispatch,
  trackRowHeight,
  listRef,
  resolveAccentColor,
  scrollSelector = ".editor-track-scroll",
  disabled = false,
}: UseTrackReorderOptions) {
  const beginWindowPointerSession = useRafCoalescedWindowPointerSession();
  const dragRef = useRef<TrackDragState | null>(null);
  const projectRef = useRef(project);
  useLayoutEffect(() => {
    projectRef.current = project;
  });
  const trackRowHeightRef = useRef(trackRowHeight);
  useLayoutEffect(() => {
    trackRowHeightRef.current = trackRowHeight;
  });
  const dispatchRef = useRef(dispatch);
  useLayoutEffect(() => {
    dispatchRef.current = dispatch;
  });
  const listRefStable = useRef(listRef);
  useLayoutEffect(() => {
    listRefStable.current = listRef;
  });
  const scrollSelectorRef = useRef(scrollSelector);
  useLayoutEffect(() => {
    scrollSelectorRef.current = scrollSelector;
  });
  const disabledRef = useRef(disabled);
  useLayoutEffect(() => {
    disabledRef.current = disabled;
  });
  const resolveAccentColorRef = useRef(resolveAccentColor);
  useLayoutEffect(() => {
    resolveAccentColorRef.current = resolveAccentColor;
  });

  const resolveScrollMetrics = useCallback(() => {
    const list = listRefStable.current.current;
    const scrollEl =
      list?.closest(scrollSelectorRef.current) ??
      (list?.parentElement as HTMLElement | null);
    if (!scrollEl) {
      return { top: 0, scrollTop: 0, left: 0, width: 0 };
    }
    const rect = scrollEl.getBoundingClientRect();
    return {
      top: rect.top,
      left: rect.left,
      width: rect.width,
      scrollTop: scrollEl.scrollTop,
    };
  }, []);

  const clearDrag = useCallback(() => {
    dragRef.current = null;
    hideTrackReorderOverlay();
    clearTrackReorderPreview();
  }, []);

  const resolveDrop = useCallback(
    (trackId: TrackId, clientY: number) => {
      const metrics = resolveScrollMetrics();
      const rows = arrangementRows(projectRef.current);
      const slot = resolveTrackReorderSlot(
        clientY,
        metrics.top,
        metrics.scrollTop,
        trackRowHeightRef.current,
        rows.length,
        rows.findIndex((row) => row.kind === "track" && row.track.id === trackId),
      );
      return resolveTrackDrop(projectRef.current, trackId, slot);
    },
    [resolveScrollMetrics],
  );

  const beginTrackDrag = useCallback(
    (event: ReactPointerEvent<HTMLElement>, track: Track) => {
      if (event.button !== 0 || disabledRef.current) return;

      const fromIndex = trackIndexInOrder(projectRef.current.tracks, track.id);
      if (fromIndex < 0) return;

      const rowRect = event.currentTarget
        .closest<HTMLElement>("[data-track-id]")
        ?.getBoundingClientRect();
      const grabOffsetY = rowRect
        ? event.clientY - rowRect.top
        : trackRowHeightRef.current / 2;

      event.preventDefault();
      dragRef.current = {
        trackId: track.id,
        fromIndex,
        fromGroupId: track.groupId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        grabOffsetY,
        active: false,
        label: track.name,
        accentColor: resolveAccentColorRef.current(track.id),
      };

      beginWindowPointerSession({
        pointerId: event.pointerId,
        startClient: { clientX: event.clientX, clientY: event.clientY },
        captureTarget: event.currentTarget,
        moveListenerOptions: { passive: false },
        coalesceMoves: false,
        onMove: (client) => {
          const drag = dragRef.current;
          if (!drag) return;

          const distance = Math.hypot(
            client.clientX - drag.startClientX,
            client.clientY - drag.startClientY,
          );
          if (!drag.active && distance < REORDER_DRAG_THRESHOLD_PX) return;

          const metrics = resolveScrollMetrics();
          const drop = resolveDrop(drag.trackId, client.clientY);

          if (!drag.active) {
            drag.active = true;
            showTrackReorderOverlay({
              label: drag.label,
              accentColor: drag.accentColor,
              left: metrics.left,
              width: metrics.width,
              height: trackRowHeightRef.current,
              clientY: client.clientY,
              grabOffsetY: drag.grabOffsetY,
            });
          } else {
            paintTrackReorderOverlay(client.clientY, drag.grabOffsetY);
          }

          setTrackReorderPreview({
            trackId: drag.trackId,
            fromIndex: drag.fromIndex,
            ...drop,
          });
        },
        onUp: (client) => {
          const drag = dragRef.current;
          clearDrag();
          if (!drag?.active) return;

          const drop = resolveDrop(drag.trackId, client.clientY);
          if (drop.toIndex === drag.fromIndex && drop.groupId === drag.fromGroupId) return;
          dispatchRef.current({
            type: "REORDER_TRACKS",
            trackId: drag.trackId,
            ...drop,
          });
        },
        onCancel: () => {
          clearDrag();
        },
      });
    },
    [beginWindowPointerSession, clearDrag, resolveDrop, resolveScrollMetrics],
  );

  return { beginTrackDrag };
}
