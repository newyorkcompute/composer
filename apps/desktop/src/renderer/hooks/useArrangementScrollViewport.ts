import { useEffect, useRef, useState, type RefObject } from "react";
import {
  indexRangeSpacerHeights,
  visibleBeatRange,
  visibleIndexRange,
  type BeatRange,
  type IndexRange,
} from "@/lib/editor/viewport-window";

export type ArrangementScrollMetrics = {
  scrollLeft: number;
  scrollTop: number;
  clientWidth: number;
  clientHeight: number;
};

export type ArrangementScrollViewport = {
  metrics: ArrangementScrollMetrics;
  trackIndexRange: IndexRange;
  beatRange: BeatRange;
  topSpacerHeight: number;
  bottomSpacerHeight: number;
};

const DEFAULT_TRACK_OVERSCAN = 3;

function beatOverscanForViewport(viewportWidth: number, pixelsPerBeat: number): number {
  if (viewportWidth <= 0 || pixelsPerBeat <= 0) return 4;
  const visibleBeats = viewportWidth / pixelsPerBeat;
  return Math.max(4, visibleBeats * 0.25);
}

function computeViewportWindow(
  metrics: ArrangementScrollMetrics,
  trackRowHeight: number,
  pixelsPerBeat: number,
  trackCount: number,
  trackOverscan: number,
  maxBeat: number,
): ArrangementScrollViewport {
  const trackIndexRange = visibleIndexRange(
    metrics.scrollTop,
    metrics.clientHeight,
    trackRowHeight,
    trackCount,
    trackOverscan,
  );
  const { topHeight, bottomHeight } = indexRangeSpacerHeights(
    trackIndexRange,
    trackRowHeight,
    trackCount,
  );
  const beatRange = visibleBeatRange(
    metrics.scrollLeft,
    metrics.clientWidth,
    pixelsPerBeat,
    beatOverscanForViewport(metrics.clientWidth, pixelsPerBeat),
    maxBeat,
  );

  return {
    metrics,
    trackIndexRange,
    beatRange,
    topSpacerHeight: topHeight,
    bottomSpacerHeight: bottomHeight,
  };
}

function rangesEqual(a: IndexRange, b: IndexRange): boolean {
  return a.startIndex === b.startIndex && a.endIndex === b.endIndex;
}

function beatRangesEqual(a: BeatRange, b: BeatRange): boolean {
  return a.startBeat === b.startBeat && a.endBeat === b.endBeat;
}

function readScrollMetrics(element: HTMLElement): ArrangementScrollMetrics {
  return {
    scrollLeft: element.scrollLeft,
    scrollTop: element.scrollTop,
    clientWidth: element.clientWidth,
    clientHeight: element.clientHeight,
  };
}

/**
 * RAF-coalesced scroll observer for arrangement viewport culling.
 * Re-renders only when the visible track index range or beat range changes.
 */
export function useArrangementScrollViewport(
  contentRef: RefObject<HTMLElement | null>,
  scrollParentSelector: string,
  options: {
    trackRowHeight: number;
    pixelsPerBeat: number;
    trackCount: number;
    maxBeat?: number;
    trackOverscan?: number;
    includeHorizontal?: boolean;
  },
): ArrangementScrollViewport {
  const {
    trackRowHeight,
    pixelsPerBeat,
    trackCount,
    maxBeat = Number.POSITIVE_INFINITY,
    trackOverscan = DEFAULT_TRACK_OVERSCAN,
    includeHorizontal = true,
  } = options;

  const [viewport, setViewport] = useState<ArrangementScrollViewport>(() =>
    computeViewportWindow(
      { scrollLeft: 0, scrollTop: 0, clientWidth: 0, clientHeight: 0 },
      trackRowHeight,
      pixelsPerBeat,
      trackCount,
      trackOverscan,
      maxBeat,
    ),
  );

  const scrollElementRef = useRef<HTMLElement | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const lastTrackRangeRef = useRef<IndexRange>(viewport.trackIndexRange);
  const lastBeatRangeRef = useRef<BeatRange>(viewport.beatRange);
  const lastSpacerRef = useRef({
    top: viewport.topSpacerHeight,
    bottom: viewport.bottomSpacerHeight,
  });

  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;

    const scrollElement = content.closest(scrollParentSelector) as HTMLElement | null;
    scrollElementRef.current = scrollElement;
    if (!scrollElement) return;

    const updateIfChanged = () => {
      rafIdRef.current = null;
      const element = scrollElementRef.current;
      if (!element) return;

      const metrics = readScrollMetrics(element);
      const nextTrackRange = visibleIndexRange(
        metrics.scrollTop,
        metrics.clientHeight,
        trackRowHeight,
        trackCount,
        trackOverscan,
      );
      const nextBeatRange = includeHorizontal
        ? visibleBeatRange(
            metrics.scrollLeft,
            metrics.clientWidth,
            pixelsPerBeat,
            beatOverscanForViewport(metrics.clientWidth, pixelsPerBeat),
            maxBeat,
          )
        : lastBeatRangeRef.current;
      const nextSpacers = indexRangeSpacerHeights(
        nextTrackRange,
        trackRowHeight,
        trackCount,
      );

      const trackChanged = !rangesEqual(nextTrackRange, lastTrackRangeRef.current);
      const beatChanged =
        includeHorizontal && !beatRangesEqual(nextBeatRange, lastBeatRangeRef.current);
      const spacerChanged =
        nextSpacers.topHeight !== lastSpacerRef.current.top ||
        nextSpacers.bottomHeight !== lastSpacerRef.current.bottom;

      if (!trackChanged && !beatChanged && !spacerChanged) return;

      lastTrackRangeRef.current = nextTrackRange;
      if (includeHorizontal) {
        lastBeatRangeRef.current = nextBeatRange;
      }
      lastSpacerRef.current = {
        top: nextSpacers.topHeight,
        bottom: nextSpacers.bottomHeight,
      };

      setViewport({
        metrics,
        trackIndexRange: nextTrackRange,
        beatRange: nextBeatRange,
        topSpacerHeight: nextSpacers.topHeight,
        bottomSpacerHeight: nextSpacers.bottomHeight,
      });
    };

    const scheduleUpdate = () => {
      if (scrollElement.dataset.zoomPreview === "true") return;
      if (rafIdRef.current !== null) return;
      rafIdRef.current = requestAnimationFrame(updateIfChanged);
    };

    const initialMetrics = readScrollMetrics(scrollElement);
    const initial = computeViewportWindow(
      initialMetrics,
      trackRowHeight,
      pixelsPerBeat,
      trackCount,
      trackOverscan,
      maxBeat,
    );
    lastTrackRangeRef.current = initial.trackIndexRange;
    lastBeatRangeRef.current = initial.beatRange;
    lastSpacerRef.current = {
      top: initial.topSpacerHeight,
      bottom: initial.bottomSpacerHeight,
    };
    setViewport(initial);

    scrollElement.addEventListener("scroll", scheduleUpdate, { passive: true });
    const resizeObserver = new ResizeObserver(scheduleUpdate);
    resizeObserver.observe(scrollElement);

    return () => {
      scrollElement.removeEventListener("scroll", scheduleUpdate);
      resizeObserver.disconnect();
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [
    contentRef,
    scrollParentSelector,
    trackRowHeight,
    pixelsPerBeat,
    trackCount,
    maxBeat,
    trackOverscan,
    includeHorizontal,
  ]);

  return viewport;
}
