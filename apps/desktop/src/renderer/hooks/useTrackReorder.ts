"use client";

import {
  useCallback,
  useLayoutEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { useRafCoalescedWindowPointerSession } from "@/hooks/useRafCoalescedWindowPointerSession";
import {
  resolveTrackReorderTargetIndex,
  trackIndexInOrder,
} from "@/lib/editor/track-reorder";
import {
  clearTrackReorderPreview,
  setTrackReorderPreview,
} from "@/lib/editor/track-reorder-ui-store";
import type { Project, StoreAction, Track, TrackId } from "@/lib/project";

const REORDER_DRAG_THRESHOLD_PX = 4;

type TrackDragState = {
  trackId: TrackId;
  fromIndex: number;
  startClientX: number;
  startClientY: number;
  active: boolean;
};

export type UseTrackReorderOptions = {
  project: Project;
  dispatch: (action: StoreAction) => void;
  trackRowHeight: number;
  listRef: RefObject<HTMLElement | null>;
  scrollSelector?: string;
  disabled?: boolean;
};

export function useTrackReorder({
  project,
  dispatch,
  trackRowHeight,
  listRef,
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

  const resolveScrollMetrics = useCallback(() => {
    const list = listRefStable.current.current;
    const scrollEl =
      list?.closest(scrollSelectorRef.current) ??
      (list?.parentElement as HTMLElement | null);
    if (!scrollEl) {
      return { top: 0, scrollTop: 0 };
    }
    return {
      top: scrollEl.getBoundingClientRect().top,
      scrollTop: scrollEl.scrollTop,
    };
  }, []);

  const clearDrag = useCallback(() => {
    dragRef.current = null;
    clearTrackReorderPreview();
  }, []);

  const beginTrackDrag = useCallback(
    (event: ReactPointerEvent<HTMLElement>, track: Track) => {
      if (event.button !== 0 || disabledRef.current) return;

      const fromIndex = trackIndexInOrder(projectRef.current.tracks, track.id);
      if (fromIndex < 0) return;

      event.preventDefault();
      dragRef.current = {
        trackId: track.id,
        fromIndex,
        startClientX: event.clientX,
        startClientY: event.clientY,
        active: false,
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
          drag.active = true;

          const metrics = resolveScrollMetrics();
          const toIndex = resolveTrackReorderTargetIndex(
            client.clientY,
            metrics.top,
            metrics.scrollTop,
            trackRowHeightRef.current,
            projectRef.current.tracks.length,
          );
          setTrackReorderPreview({
            trackId: drag.trackId,
            fromIndex: drag.fromIndex,
            toIndex,
          });
        },
        onUp: (client) => {
          const drag = dragRef.current;
          clearDrag();
          if (!drag?.active) return;

          const metrics = resolveScrollMetrics();
          const toIndex = resolveTrackReorderTargetIndex(
            client.clientY,
            metrics.top,
            metrics.scrollTop,
            trackRowHeightRef.current,
            projectRef.current.tracks.length,
          );
          if (toIndex === drag.fromIndex) return;

          dispatchRef.current({
            type: "REORDER_TRACKS",
            trackId: drag.trackId,
            toIndex,
          });
        },
        onCancel: () => {
          clearDrag();
        },
      });
    },
    [beginWindowPointerSession, clearDrag, resolveScrollMetrics],
  );

  return { beginTrackDrag };
}
