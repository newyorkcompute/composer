"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type RefObject,
} from "react";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { useProjectStore } from "@/hooks/useProjectStore";
import {
  applyShiftWheelHorizontalScroll,
  barToPx,
  clampPixelsPerBeat,
  clampTrackRowHeight,
  computeHorizontalZoomScroll,
  computeVerticalZoomScroll,
  DEFAULT_PIXELS_PER_BEAT,
  HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR,
  wheelZoomFactor,
} from "@/lib/editor/zoom";
import { createCoalescedHorizontalWheelZoom } from "@/lib/editor/wheel-zoom-coalescer";
import { projectEndBeat } from "@/lib/editor/clip-edit";
import { createArrangementScrollSync } from "@/lib/editor/arrangement-scroll-sync";

export function useEditorArrangementScroll(params: {
  rightRailOpen: boolean;
  composerWidth: number;
  trackHeaderWidth: number;
  viewportWidth: number;
}): {
  timelineScrollRef: RefObject<HTMLDivElement | null>;
  clipScrollRef: RefObject<HTMLDivElement | null>;
  trackScrollRef: RefObject<HTMLDivElement | null>;
  revealSelectedTrack: (trackIndex: number) => void;
  handleClipScroll: (e: React.UIEvent<HTMLDivElement>) => void;
  handleTimelineScroll: (e: React.UIEvent<HTMLDivElement>) => void;
} {
  const { rightRailOpen, composerWidth, trackHeaderWidth, viewportWidth } =
    params;
  const { project } = useProjectStore();
  const {
    pixelsPerBeat,
    trackRowHeight,
    minPixelsPerBeat,
    setMinPixelsPerBeat,
    setPixelsPerBeat,
    setTrackRowHeight,
  } = useArrangementZoom();

  const timelineScrollRef = useRef<HTMLDivElement>(null);
  const clipScrollRef = useRef<HTMLDivElement>(null);
  const trackScrollRef = useRef<HTMLDivElement>(null);
  const scrollSyncRef = useRef(
    createArrangementScrollSync(() => ({
      clip: clipScrollRef.current,
      timeline: timelineScrollRef.current,
      track: trackScrollRef.current,
    })),
  );
  const revealSelectedTrack = useCallback(
    (trackIndex: number) => {
      const clipScroll = clipScrollRef.current;
      if (!clipScroll) return;

      const trackTop = trackIndex * trackRowHeight;
      const trackBottom = trackTop + trackRowHeight;
      const viewportTop = clipScroll.scrollTop;
      const viewportBottom = viewportTop + clipScroll.clientHeight;
      let nextScrollTop = viewportTop;

      if (trackTop < viewportTop) {
        nextScrollTop = trackTop;
      } else if (trackBottom > viewportBottom) {
        nextScrollTop = Math.max(0, trackBottom - clipScroll.clientHeight);
      }

      if (nextScrollTop === viewportTop) return;
      clipScroll.scrollTop = nextScrollTop;
      scrollSyncRef.current.applyFollowersFromClip(
        clipScroll.scrollLeft,
        nextScrollTop,
      );
    },
    [trackRowHeight],
  );
  const didSetInitialScroll = useRef(false);
  const pendingZoomScroll = useRef<{
    scrollLeft?: number;
    scrollTop?: number;
  } | null>(null);
  const prevZoom = useRef({ pixelsPerBeat, trackRowHeight });
  const pixelsPerBeatRef = useRef(pixelsPerBeat);
  const minPixelsPerBeatRef = useRef(minPixelsPerBeat);
  const setPixelsPerBeatRef = useRef(setPixelsPerBeat);
  const horizontalWheelZoomRef = useRef<ReturnType<
    typeof createCoalescedHorizontalWheelZoom
  > | null>(null);

  pixelsPerBeatRef.current = pixelsPerBeat;
  minPixelsPerBeatRef.current = minPixelsPerBeat;
  setPixelsPerBeatRef.current = setPixelsPerBeat;

  const previewHorizontalZoom = useCallback(
    (scale: number, scrollLeft: number) => {
      const clipScroll = clipScrollRef.current;
      const timelineScroll = timelineScrollRef.current;
      const clipArea =
        clipScroll?.querySelector<HTMLElement>(".editor-clip-area");

      if (clipArea) {
        clipArea.dataset.zoomPreview = "true";
        clipArea.style.setProperty(
          HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR,
          String(scale),
        );
      }
      if (clipScroll) clipScroll.dataset.zoomPreview = "true";
      if (timelineScroll) {
        timelineScroll.dataset.zoomPreview = "true";
        timelineScroll.style.setProperty(
          HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR,
          String(scale),
        );
      }

      if (clipScroll) {
        clipScroll.scrollLeft = scrollLeft;
        scrollSyncRef.current.applyFollowersFromClip(
          scrollLeft,
          clipScroll.scrollTop,
        );
      } else if (timelineScroll) {
        timelineScroll.scrollLeft = scrollLeft;
      }
    },
    [],
  );

  const clearHorizontalZoomPreview = useCallback(() => {
    const clipScroll = clipScrollRef.current;
    const timelineScroll = timelineScrollRef.current;
    const clipArea =
      clipScroll?.querySelector<HTMLElement>(".editor-clip-area");

    if (clipArea) {
      delete clipArea.dataset.zoomPreview;
      clipArea.style.removeProperty(HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR);
    }
    if (timelineScroll) {
      timelineScroll.style.removeProperty(HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR);
    }
    for (const scrollElement of [clipScroll, timelineScroll]) {
      if (!scrollElement?.dataset.zoomPreview) continue;
      delete scrollElement.dataset.zoomPreview;
      scrollElement.dispatchEvent(new Event("scroll", { bubbles: true }));
    }
  }, []);

  if (!horizontalWheelZoomRef.current) {
    horizontalWheelZoomRef.current = createCoalescedHorizontalWheelZoom({
      getPixelsPerBeat: () => pixelsPerBeatRef.current,
      setPixelsPerBeat: (value) => setPixelsPerBeatRef.current(value),
      applyWheelDelta: (current, delta) =>
        Math.max(
          minPixelsPerBeatRef.current,
          clampPixelsPerBeat(current * wheelZoomFactor(delta)),
        ),
      pendingZoomScroll,
      previewZoom: previewHorizontalZoom,
      clearZoomPreview: clearHorizontalZoomPreview,
    });
  }

  useEffect(() => {
    const maxBeat = projectEndBeat(
      project.lengthBars,
      project.timeSignature.beatsPerBar,
    );
    const clipViewportWidth = clipScrollRef.current?.clientWidth ?? 0;
    if (maxBeat <= 0 || clipViewportWidth <= 0) return;
    setMinPixelsPerBeat(
      Math.min(
        DEFAULT_PIXELS_PER_BEAT,
        clampPixelsPerBeat(clipViewportWidth / maxBeat),
      ),
    );
  }, [
    rightRailOpen,
    composerWidth,
    project.lengthBars,
    project.timeSignature.beatsPerBar,
    setMinPixelsPerBeat,
    trackHeaderWidth,
    viewportWidth,
  ]);

  useEffect(() => () => scrollSyncRef.current.cancel(), []);

  useLayoutEffect(() => {
    horizontalWheelZoomRef.current?.syncPixelsPerBeat(pixelsPerBeat);
  }, [pixelsPerBeat]);

  useEffect(
    () => () => horizontalWheelZoomRef.current?.dispose(),
    [],
  );

  useEffect(() => {
    if (didSetInitialScroll.current) return;
    const startBar = project.selection.barRange?.startBar;
    if (startBar === undefined) return;

    const left = Math.max(
      0,
      barToPx(startBar - 1, project.timeSignature.beatsPerBar, pixelsPerBeat),
    );
    if (timelineScrollRef.current) timelineScrollRef.current.scrollLeft = left;
    if (clipScrollRef.current) clipScrollRef.current.scrollLeft = left;
    didSetInitialScroll.current = true;
  }, [project.selection.barRange, project.timeSignature.beatsPerBar, pixelsPerBeat]);

  useLayoutEffect(() => {
    const clipEl = clipScrollRef.current;
    if (!clipEl) {
      prevZoom.current = { pixelsPerBeat, trackRowHeight };
      return;
    }

    const prev = prevZoom.current;
    const pending = pendingZoomScroll.current;
    let scrollLeft = clipEl.scrollLeft;
    let scrollTop = clipEl.scrollTop;

    if (prev.pixelsPerBeat !== pixelsPerBeat) {
      scrollLeft =
        pending?.scrollLeft ??
        computeHorizontalZoomScroll(
          clipEl.scrollLeft,
          clipEl.clientWidth / 2,
          prev.pixelsPerBeat,
          pixelsPerBeat,
        );
    }

    if (prev.trackRowHeight !== trackRowHeight) {
      scrollTop =
        pending?.scrollTop ??
        computeVerticalZoomScroll(
          clipEl.scrollTop,
          clipEl.clientHeight / 2,
          prev.trackRowHeight,
          trackRowHeight,
        );
    }

    clipEl.scrollLeft = scrollLeft;
    clipEl.scrollTop = scrollTop;
    scrollSyncRef.current.applyFollowersFromClip(scrollLeft, scrollTop);
    pendingZoomScroll.current = null;
    prevZoom.current = { pixelsPerBeat, trackRowHeight };
  }, [pixelsPerBeat, trackRowHeight]);

  useEffect(() => {
    const clipEl = clipScrollRef.current;
    const timelineEl = timelineScrollRef.current;
    if (!clipEl || !timelineEl) return;

    const onClipWheel = (e: WheelEvent) => {
      if (e.metaKey || e.ctrlKey) {
        horizontalWheelZoomRef.current?.handleWheel(e, clipEl);
        return;
      }

      if (e.altKey) {
        const delta = e.deltaY || e.deltaX;
        if (delta === 0) return;

        e.preventDefault();
        const factor = delta > 0 ? 0.92 : 1.08;
        const newTrackRowHeight = clampTrackRowHeight(trackRowHeight * factor);
        if (newTrackRowHeight === trackRowHeight) return;

        const rect = clipEl.getBoundingClientRect();
        pendingZoomScroll.current = {
          ...pendingZoomScroll.current,
          scrollTop: computeVerticalZoomScroll(
            clipEl.scrollTop,
            e.clientY - rect.top,
            trackRowHeight,
            newTrackRowHeight,
          ),
        };
        setTrackRowHeight(newTrackRowHeight);
        return;
      }

      applyShiftWheelHorizontalScroll(clipEl, e);
    };

    const onTimelineWheel = (e: WheelEvent) => {
      if (e.metaKey || e.ctrlKey) {
        horizontalWheelZoomRef.current?.handleWheel(e, timelineEl);
        return;
      }
      applyShiftWheelHorizontalScroll(timelineEl, e);
    };

    clipEl.addEventListener("wheel", onClipWheel, { passive: false });
    timelineEl.addEventListener("wheel", onTimelineWheel, { passive: false });
    return () => {
      clipEl.removeEventListener("wheel", onClipWheel);
      timelineEl.removeEventListener("wheel", onTimelineWheel);
    };
  }, [trackRowHeight, setTrackRowHeight]);

  const handleClipScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      const { scrollLeft, scrollTop } = e.currentTarget;
      scrollSyncRef.current.handleClipScroll(scrollLeft, scrollTop);
    },
    [],
  );

  const handleTimelineScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      scrollSyncRef.current.handleTimelineScroll(e.currentTarget.scrollLeft);
    },
    [],
  );

  return {
    timelineScrollRef,
    clipScrollRef,
    trackScrollRef,
    revealSelectedTrack,
    handleClipScroll,
    handleTimelineScroll,
  };
}
