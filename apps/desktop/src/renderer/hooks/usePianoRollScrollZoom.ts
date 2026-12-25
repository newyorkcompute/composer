"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type RefObject,
} from "react";
import {
  computeFittedPianoPixelsPerBeat,
  pianoWheelZoomPixelsPerBeat,
  pianoWheelZoomRowHeight,
} from "@/lib/editor/piano-roll-zoom";
import { createCoalescedHorizontalWheelZoom } from "@/lib/editor/wheel-zoom-coalescer";
import { centeredPianoScrollTop } from "@/lib/editor/piano-roll";
import {
  applyShiftWheelHorizontalScroll,
  clampScrollOffset,
  computeHorizontalZoomScroll,
  computeVerticalZoomScroll,
  HORIZONTAL_ZOOM_PREVIEW_INVERSE_SCALE_VAR,
  HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR,
  isTimeZoomWheelEvent,
} from "@/lib/editor/zoom";
import type { MidiClip } from "@composer/song";

export type UsePianoRollScrollZoomOptions = {
  gridScrollRef: RefObject<HTMLDivElement | null>;
  gridContentRef: RefObject<HTMLDivElement | null>;
  keyboardScrollRef: RefObject<HTMLDivElement | null>;
  rulerRef: RefObject<HTMLDivElement | null>;
  velocityLaneRef: RefObject<HTMLDivElement | null>;
  selectedClip: MidiClip | null;
  selectedSourceDuration: number;
  viewportWidth: number;
  pixelsPerBeat: number;
  rowHeight: number;
  panelHeight: number;
  contentWidth: number;
  rollHeight: number;
  setPixelsPerBeat: (value: number) => void;
  setRowHeight: (value: number) => void;
  resetHorizontalZoom: () => void;
  zoomHorizontal: (direction: "in" | "out") => void;
};

export function usePianoRollScrollZoom({
  gridScrollRef,
  gridContentRef,
  keyboardScrollRef,
  rulerRef,
  velocityLaneRef,
  selectedClip,
  selectedSourceDuration,
  viewportWidth,
  pixelsPerBeat,
  rowHeight,
  panelHeight,
  contentWidth,
  rollHeight,
  setPixelsPerBeat,
  setRowHeight,
  resetHorizontalZoom,
  zoomHorizontal,
}: UsePianoRollScrollZoomOptions) {
  const centeredClipIdRef = useRef<string | null | undefined>(undefined);
  const fitClipModeRef = useRef(false);
  const fitClipClipIdRef = useRef<string | null>(null);
  const prevZoom = useRef({ pixelsPerBeat, rowHeight });
  const pendingZoomScroll = useRef<{
    scrollLeft?: number;
    scrollTop?: number;
  } | null>(null);
  const pixelsPerBeatRef = useRef(pixelsPerBeat);
  useLayoutEffect(() => {
    pixelsPerBeatRef.current = pixelsPerBeat;
  });
  const horizontalWheelZoomRef = useRef<ReturnType<
    typeof createCoalescedHorizontalWheelZoom
  > | null>(null);

  const exitFitClipMode = useCallback(() => {
    fitClipModeRef.current = false;
  }, []);

  const applyUserPixelsPerBeat = useCallback(
    (value: number) => {
      exitFitClipMode();
      setPixelsPerBeat(value);
    },
    [exitFitClipMode, setPixelsPerBeat],
  );

  const setPixelsPerBeatRef = useRef(applyUserPixelsPerBeat);
  useLayoutEffect(() => {
    setPixelsPerBeatRef.current = applyUserPixelsPerBeat;
  });

  const previewScaleRef = useRef(1);

  /** Move the ruler and the velocity lane with the grid, in the same frame. */
  const syncTimeFollowers = useCallback(() => {
    const grid = gridScrollRef.current;
    if (!grid) return;
    for (const follower of [rulerRef.current, velocityLaneRef.current]) {
      if (!follower) continue;
      follower.style.setProperty("--time-scroll-x", `${-grid.scrollLeft}px`);
      follower.style.setProperty(
        HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR,
        String(previewScaleRef.current),
      );
    }
  }, [gridScrollRef, rulerRef, velocityLaneRef]);

  const previewHorizontalZoom = useCallback(
    (scale: number, scrollLeft: number) => {
      const gridScroll = gridScrollRef.current;
      const gridContent = gridContentRef.current;
      if (!gridScroll || !gridContent) return;

      gridScroll.dataset.zoomPreview = "true";
      gridScroll.style.setProperty(
        HORIZONTAL_ZOOM_PREVIEW_INVERSE_SCALE_VAR,
        String(1 / scale),
      );
      gridContent.style.transformOrigin = "left top";
      gridContent.style.willChange = "transform";
      gridContent.style.transform = `scaleX(${scale})`;
      gridScroll.scrollLeft = scrollLeft;
      previewScaleRef.current = scale;
      syncTimeFollowers();
    },
    [gridContentRef, gridScrollRef, syncTimeFollowers],
  );

  const clearHorizontalZoomPreview = useCallback(() => {
    const gridScroll = gridScrollRef.current;
    const gridContent = gridContentRef.current;
    if (gridContent) {
      gridContent.style.removeProperty("transform");
      gridContent.style.removeProperty("transform-origin");
      gridContent.style.removeProperty("will-change");
    }
    if (gridScroll?.dataset.zoomPreview) {
      delete gridScroll.dataset.zoomPreview;
      gridScroll.style.removeProperty(
        HORIZONTAL_ZOOM_PREVIEW_INVERSE_SCALE_VAR,
      );
      gridScroll.dispatchEvent(new Event("scroll"));
    }
    previewScaleRef.current = 1;
    syncTimeFollowers();
  }, [gridContentRef, gridScrollRef, syncTimeFollowers]);

  const syncKeyboardScroll = useCallback(
    (scrollTop: number) => {
      if (keyboardScrollRef.current) {
        keyboardScrollRef.current.scrollTop = scrollTop;
      }
    },
    [keyboardScrollRef],
  );

  const clampGridScroll = useCallback(
    (scrollLeft: number, scrollTop: number) => {
      const grid = gridScrollRef.current;
      if (!grid) return { scrollLeft, scrollTop };
      return {
        scrollLeft: clampScrollOffset(scrollLeft, contentWidth, grid.clientWidth),
        scrollTop: clampScrollOffset(scrollTop, rollHeight, grid.clientHeight),
      };
    },
    [contentWidth, gridScrollRef, rollHeight],
  );

  useLayoutEffect(() => {
    const clipId = selectedClip?.id ?? null;
    if (fitClipClipIdRef.current !== clipId) {
      fitClipClipIdRef.current = clipId;
      fitClipModeRef.current = clipId !== null;
    }
  }, [selectedClip?.id]);

  useLayoutEffect(() => {
    if (!fitClipModeRef.current || selectedClip?.id == null || viewportWidth <= 0) {
      return;
    }

    const fitted = computeFittedPianoPixelsPerBeat(
      selectedSourceDuration,
      viewportWidth,
    );
    if (fitted !== pixelsPerBeatRef.current) {
      pendingZoomScroll.current = {
        ...pendingZoomScroll.current,
        scrollLeft: 0,
      };
      setPixelsPerBeat(fitted);
      return;
    }

    const pendingScrollTop = pendingZoomScroll.current?.scrollTop;
    pendingZoomScroll.current =
      pendingScrollTop === undefined ? null : { scrollTop: pendingScrollTop };
    const grid = gridScrollRef.current;
    if (grid && grid.scrollLeft !== 0) {
      grid.scrollLeft = 0;
    }
  }, [
    gridScrollRef,
    selectedClip?.id,
    selectedSourceDuration,
    setPixelsPerBeat,
    viewportWidth,
  ]);

  useLayoutEffect(() => {
    const grid = gridScrollRef.current;
    if (!grid) return;

    const { scrollTop } = clampGridScroll(grid.scrollLeft, grid.scrollTop);
    if (scrollTop !== grid.scrollTop) {
      grid.scrollTop = scrollTop;
      syncKeyboardScroll(scrollTop);
    }
  }, [clampGridScroll, gridScrollRef, panelHeight, rollHeight, contentWidth, syncKeyboardScroll]);

  useLayoutEffect(() => {
    const grid = gridScrollRef.current;
    if (!grid) {
      prevZoom.current = { pixelsPerBeat, rowHeight };
      return;
    }

    const prev = prevZoom.current;
    const pending = pendingZoomScroll.current;
    let scrollLeft = grid.scrollLeft;
    let scrollTop = grid.scrollTop;

    if (prev.pixelsPerBeat !== pixelsPerBeat) {
      scrollLeft =
        pending?.scrollLeft ??
        computeHorizontalZoomScroll(
          grid.scrollLeft,
          grid.clientWidth / 2,
          prev.pixelsPerBeat,
          pixelsPerBeat,
        );
    }

    if (prev.rowHeight !== rowHeight) {
      scrollTop =
        pending?.scrollTop ??
        computeVerticalZoomScroll(
          grid.scrollTop,
          grid.clientHeight / 2,
          prev.rowHeight,
          rowHeight,
        );
    }

    const clamped = clampGridScroll(scrollLeft, scrollTop);
    grid.scrollLeft = clamped.scrollLeft;
    grid.scrollTop = clamped.scrollTop;
    syncKeyboardScroll(clamped.scrollTop);

    pendingZoomScroll.current = null;
    prevZoom.current = { pixelsPerBeat, rowHeight };
  }, [
    clampGridScroll,
    gridScrollRef,
    pixelsPerBeat,
    rowHeight,
    syncKeyboardScroll,
  ]);

  useLayoutEffect(() => {
    const grid = gridScrollRef.current;
    if (!grid) return;

    const clipId = selectedClip?.id ?? null;
    if (centeredClipIdRef.current === clipId) return;
    centeredClipIdRef.current = clipId;

    const focusPitch =
      selectedClip && selectedClip.notes.length > 0
        ? (Math.min(...selectedClip.notes.map((note) => note.pitch)) +
            Math.max(...selectedClip.notes.map((note) => note.pitch))) /
          2
        : 60;
    const scrollTop = centeredPianoScrollTop(focusPitch, grid.clientHeight, rowHeight);
    const clamped = clampGridScroll(grid.scrollLeft, scrollTop);
    grid.scrollTop = clamped.scrollTop;
    syncKeyboardScroll(clamped.scrollTop);
  }, [clampGridScroll, gridScrollRef, rowHeight, selectedClip, syncKeyboardScroll]);

  const handleGridScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      syncKeyboardScroll(e.currentTarget.scrollTop);
      syncTimeFollowers();
    },
    [syncKeyboardScroll, syncTimeFollowers],
  );

  useLayoutEffect(() => {
    const zoom = createCoalescedHorizontalWheelZoom({
      getPixelsPerBeat: () => pixelsPerBeatRef.current,
      setPixelsPerBeat: (value) => setPixelsPerBeatRef.current(value),
      applyWheelDelta: pianoWheelZoomPixelsPerBeat,
      pendingZoomScroll,
      previewZoom: previewHorizontalZoom,
      clearZoomPreview: clearHorizontalZoomPreview,
    });
    horizontalWheelZoomRef.current = zoom;
    return () => {
      zoom.dispose();
      horizontalWheelZoomRef.current = null;
    };
  }, [clearHorizontalZoomPreview, previewHorizontalZoom]);

  useLayoutEffect(() => {
    horizontalWheelZoomRef.current?.syncPixelsPerBeat(pixelsPerBeat);
  }, [pixelsPerBeat]);

  // After the effects above, which can move the grid, and for a velocity lane that just appeared.
  useLayoutEffect(syncTimeFollowers, [
    syncTimeFollowers,
    selectedClip?.id,
    pixelsPerBeat,
    contentWidth,
  ]);

  useEffect(() => {
    const gridEl = gridScrollRef.current;
    if (!gridEl) return;

    const onGridWheel = (e: WheelEvent) => {
      if (isTimeZoomWheelEvent(e)) {
        e.preventDefault();
        horizontalWheelZoomRef.current?.handleWheel(e, gridEl);
        return;
      }

      if (e.altKey) {
        const delta = e.deltaY || e.deltaX;
        if (delta === 0) return;

        e.preventDefault();
        const newRowHeight = pianoWheelZoomRowHeight(rowHeight, delta);
        if (newRowHeight === rowHeight) return;

        const rect = gridEl.getBoundingClientRect();
        pendingZoomScroll.current = {
          ...pendingZoomScroll.current,
          scrollTop: computeVerticalZoomScroll(
            gridEl.scrollTop,
            e.clientY - rect.top,
            rowHeight,
            newRowHeight,
          ),
        };
        setRowHeight(newRowHeight);
        return;
      }

      applyShiftWheelHorizontalScroll(gridEl, e);
    };

    gridEl.addEventListener("wheel", onGridWheel, { passive: false, capture: true });
    return () => {
      gridEl.removeEventListener("wheel", onGridWheel, { capture: true });
    };
  }, [gridScrollRef, rowHeight, setRowHeight]);

  const handleResetTimeZoom = useCallback(() => {
    fitClipModeRef.current = true;
    if (selectedClip && viewportWidth > 0 && selectedSourceDuration > 0) {
      const fitted = computeFittedPianoPixelsPerBeat(
        selectedSourceDuration,
        viewportWidth,
      );
      if (fitted !== pixelsPerBeatRef.current) {
        pendingZoomScroll.current = {
          ...pendingZoomScroll.current,
          scrollLeft: 0,
        };
        setPixelsPerBeat(fitted);
      } else {
        const pendingScrollTop = pendingZoomScroll.current?.scrollTop;
        pendingZoomScroll.current =
          pendingScrollTop === undefined ? null : { scrollTop: pendingScrollTop };
        const grid = gridScrollRef.current;
        if (grid && grid.scrollLeft !== 0) {
          grid.scrollLeft = 0;
        }
      }
      return;
    }
    resetHorizontalZoom();
  }, [
    gridScrollRef,
    resetHorizontalZoom,
    selectedClip,
    selectedSourceDuration,
    setPixelsPerBeat,
    viewportWidth,
  ]);

  const handleZoomHorizontal = useCallback(
    (direction: "in" | "out") => {
      exitFitClipMode();
      zoomHorizontal(direction);
    },
    [exitFitClipMode, zoomHorizontal],
  );

  return {
    handleGridScroll,
    handleResetTimeZoom,
    handleZoomHorizontal,
  };
}
