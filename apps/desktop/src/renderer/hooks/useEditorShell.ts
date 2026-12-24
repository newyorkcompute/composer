"use client";

import { barBeats } from "@composer/song/time-signature";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { useProjectStore } from "@/hooks/useProjectStore";
import {
  BROWSER_LAYOUT_BREAKPOINT,
  COMPOSER_LAYOUT_BREAKPOINT,
  COMPOSER_PANEL_DEFAULT_WIDTH,
  BROWSER_PANEL_DEFAULT_WIDTH,
  EDITOR_SHELL_CSS_VARS,
  PIANO_ROLL_DEFAULT_HEIGHT,
  TRACK_HEADER_DEFAULT_WIDTH,
  browserPanelBounds,
  clampToBounds,
  composerPanelDesktopBounds,
  composerPanelMobileBounds,
  effectivePianoRollHeight,
  pianoRollBounds,
  setEditorShellCssVar,
  trackHeaderBounds,
} from "@/lib/editor/panel-resize";
import {
  applyShiftWheelHorizontalScroll,
  barToPx,
  clampPixelsPerBeat,
  clampTrackRowHeight,
  computeHorizontalZoomScroll,
  computeVerticalZoomScroll,
  DEFAULT_PIXELS_PER_BEAT,
  HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR,
  isTimeZoomWheelEvent,
  wheelZoomFactor,
} from "@/lib/editor/zoom";
import { createCoalescedHorizontalWheelZoom } from "@/lib/editor/wheel-zoom-coalescer";
import { projectEndBeat } from "@composer/song/clip-edit";
import { songEndBeat } from "@composer/song/song-end";
import { createArrangementScrollSync } from "@/lib/editor/arrangement-scroll-sync";
import {
  isArrangementPointerDragActive,
  registerArrangementHorizontalZoomSink,
} from "@/lib/editor/arrangement-pointer-drag-guard";

export function useEditorShell(params: {
  composerOpen: boolean;
  browserOpen: boolean;
  bottomEditorCollapsed: boolean;
  arrangementReady: boolean;
}): {
  shellRef: RefObject<HTMLDivElement | null>;
  pianoRollExpandedHeight: number;
  pianoRollSizeBounds: ReturnType<typeof pianoRollBounds>;
  composerWidth: number;
  composerDesktopBounds: ReturnType<typeof composerPanelDesktopBounds>;
  composerMobileHeight: number;
  composerMobileBounds: ReturnType<typeof composerPanelMobileBounds>;
  browserWidth: number;
  browserDesktopBounds: ReturnType<typeof browserPanelBounds>;
  trackHeaderWidth: number;
  trackHeaderSizeBounds: ReturnType<typeof trackHeaderBounds>;
  pianoRollHeight: number;
  setPianoRollPanelHeight: React.Dispatch<React.SetStateAction<number>>;
  setComposerPanelWidth: React.Dispatch<React.SetStateAction<number>>;
  setComposerPanelMobileHeight: React.Dispatch<React.SetStateAction<number>>;
  setBrowserPanelWidth: React.Dispatch<React.SetStateAction<number>>;
  setTrackHeaderPanelWidth: React.Dispatch<React.SetStateAction<number>>;
  previewPianoRollHeight: (height: number) => void;
  previewComposerPanelWidth: (width: number) => void;
  previewComposerPanelMobileHeight: (height: number) => void;
  previewBrowserPanelWidth: (width: number) => void;
  previewTrackHeaderWidth: (width: number) => void;
  timelineScrollRef: RefObject<HTMLDivElement | null>;
  clipScrollRef: RefObject<HTMLDivElement | null>;
  trackScrollRef: RefObject<HTMLDivElement | null>;
  revealSelectedTrack: (rowIndex: number) => void;
  fitSong: () => void;
  handleClipScroll: (e: React.UIEvent<HTMLDivElement>) => void;
  handleTimelineScroll: (e: React.UIEvent<HTMLDivElement>) => void;
  pixelsPerBeat: number;
  trackRowHeight: number;
} {
  const { composerOpen, browserOpen, bottomEditorCollapsed, arrangementReady } = params;

  const shellRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ width: 1280, height: 800 });
  const [pianoRollPanelHeight, setPianoRollPanelHeight] = useState(
    PIANO_ROLL_DEFAULT_HEIGHT,
  );
  const [composerPanelWidth, setComposerPanelWidth] = useState(
    COMPOSER_PANEL_DEFAULT_WIDTH,
  );
  const [browserPanelWidth, setBrowserPanelWidth] = useState(
    BROWSER_PANEL_DEFAULT_WIDTH,
  );
  const [composerPanelMobileHeight, setComposerPanelMobileHeight] = useState(280);
  const [trackHeaderPanelWidth, setTrackHeaderPanelWidth] = useState(
    TRACK_HEADER_DEFAULT_WIDTH,
  );

  useEffect(() => {
    const updateViewport = () => {
      setViewport({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };

    updateViewport();
    window.addEventListener("resize", updateViewport);
    return () => window.removeEventListener("resize", updateViewport);
  }, []);

  const pianoRollSizeBounds = pianoRollBounds(viewport.height);
  const composerDesktopBounds = composerPanelDesktopBounds(viewport.width);
  const composerMobileBounds = composerPanelMobileBounds(viewport.height);

  const pianoRollExpandedHeight = clampToBounds(
    pianoRollPanelHeight,
    pianoRollSizeBounds,
  );
  const pianoRollHeight = effectivePianoRollHeight(
    pianoRollExpandedHeight,
    bottomEditorCollapsed,
    pianoRollSizeBounds,
  );
  const composerWidth = clampToBounds(composerPanelWidth, composerDesktopBounds);
  const editorMainWidth = composerOpen && viewport.width > COMPOSER_LAYOUT_BREAKPOINT
    ? viewport.width - composerWidth
    : viewport.width;
  const browserDesktopBounds = browserPanelBounds(editorMainWidth);
  const browserWidth = clampToBounds(browserPanelWidth, browserDesktopBounds);
  const browserOccupiedWidth =
    browserOpen && viewport.width > BROWSER_LAYOUT_BREAKPOINT ? browserWidth : 0;
  const trackHeaderSizeBounds = trackHeaderBounds(
    Math.max(0, editorMainWidth - browserOccupiedWidth),
  );
  const composerMobileHeight = clampToBounds(
    composerPanelMobileHeight,
    composerMobileBounds,
  );
  const trackHeaderWidth = clampToBounds(
    trackHeaderPanelWidth,
    trackHeaderSizeBounds,
  );

  const previewShellPanelSize = useCallback(
    (varName: string, valuePx: number) => {
      setEditorShellCssVar(shellRef.current, varName, valuePx);
    },
    [],
  );

  const previewPianoRollHeight = useCallback(
    (height: number) => {
      previewShellPanelSize(EDITOR_SHELL_CSS_VARS.pianoRollHeight, height);
    },
    [previewShellPanelSize],
  );

  const previewComposerPanelWidth = useCallback(
    (width: number) => {
      previewShellPanelSize(EDITOR_SHELL_CSS_VARS.composerPanelWidth, width);
    },
    [previewShellPanelSize],
  );

  const previewComposerPanelMobileHeight = useCallback(
    (height: number) => {
      previewShellPanelSize(
        EDITOR_SHELL_CSS_VARS.composerPanelMobileHeight,
        height,
      );
    },
    [previewShellPanelSize],
  );

  const previewBrowserPanelWidth = useCallback(
    (width: number) => {
      previewShellPanelSize(EDITOR_SHELL_CSS_VARS.browserPanelWidth, width);
    },
    [previewShellPanelSize],
  );

  const previewTrackHeaderWidth = useCallback(
    (width: number) => {
      previewShellPanelSize(EDITOR_SHELL_CSS_VARS.trackHeaderWidth, width);
    },
    [previewShellPanelSize],
  );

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
  const scrollSyncRef = useRef<ReturnType<typeof createArrangementScrollSync> | null>(null);
  if (scrollSyncRef.current === null) {
    scrollSyncRef.current = createArrangementScrollSync(() => ({
      clip: clipScrollRef.current,
      timeline: timelineScrollRef.current,
      track: trackScrollRef.current,
    }));
  }
  const revealSelectedTrack = useCallback(
    (rowIndex: number) => {
      const clipScroll = clipScrollRef.current;
      if (!clipScroll) return;

      const trackTop = rowIndex * trackRowHeight;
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
      scrollSyncRef.current!.applyFollowersFromClip(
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
  useLayoutEffect(() => {
    pixelsPerBeatRef.current = pixelsPerBeat;
  });
  const minPixelsPerBeatRef = useRef(minPixelsPerBeat);
  useLayoutEffect(() => {
    minPixelsPerBeatRef.current = minPixelsPerBeat;
  });
  const setPixelsPerBeatRef = useRef(setPixelsPerBeat);
  useLayoutEffect(() => {
    setPixelsPerBeatRef.current = setPixelsPerBeat;
  });
  const horizontalWheelZoomRef = useRef<ReturnType<
    typeof createCoalescedHorizontalWheelZoom
  > | null>(null);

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
        timelineScroll.style.setProperty(
          HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR,
          String(scale),
        );
      }

      if (clipScroll) {
        clipScroll.scrollLeft = scrollLeft;
        // Read back, because the browser limits and rounds it.
        scrollSyncRef.current!.applyFollowersFromClip(
          clipScroll.scrollLeft,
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
    if (clipScroll?.dataset.zoomPreview) {
      delete clipScroll.dataset.zoomPreview;
      clipScroll.dispatchEvent(new Event("scroll", { bubbles: true }));
    }
  }, []);

  const finalizeHorizontalWheelZoom = useCallback(() => {
    horizontalWheelZoomRef.current?.finalizePreview();
    clearHorizontalZoomPreview();
  }, [clearHorizontalZoomPreview]);

  useEffect(() => {
    registerArrangementHorizontalZoomSink({
      finalizePreview: finalizeHorizontalWheelZoom,
    });
    return () => registerArrangementHorizontalZoomSink(null);
  }, [finalizeHorizontalWheelZoom]);

  useEffect(() => {
    if (!arrangementReady) return;
    const maxBeat = projectEndBeat(
      project.lengthBars,
      barBeats(project.timeSignature),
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
    arrangementReady,
    browserOccupiedWidth,
    browserOpen,
    composerOpen,
    composerWidth,
    project.lengthBars,
    project.timeSignature,
    setMinPixelsPerBeat,
    trackHeaderWidth,
    viewport.width,
  ]);

  useEffect(() => () => scrollSyncRef.current!.cancel(), []);

  useLayoutEffect(() => {
    const zoom = createCoalescedHorizontalWheelZoom({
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
    horizontalWheelZoomRef.current = zoom;
    return () => {
      zoom.dispose();
      horizontalWheelZoomRef.current = null;
    };
  }, [clearHorizontalZoomPreview, previewHorizontalZoom]);

  useLayoutEffect(() => {
    horizontalWheelZoomRef.current?.syncPixelsPerBeat(pixelsPerBeat);
  }, [pixelsPerBeat]);

  useEffect(() => {
    if (didSetInitialScroll.current) return;
    const startBar = project.selection.barRange?.startBar;
    if (startBar === undefined) return;

    const left = Math.max(
      0,
      barToPx(startBar - 1, barBeats(project.timeSignature), pixelsPerBeat),
    );
    if (timelineScrollRef.current) timelineScrollRef.current.scrollLeft = left;
    if (clipScrollRef.current) clipScrollRef.current.scrollLeft = left;
    didSetInitialScroll.current = true;
  }, [project.selection.barRange, project.timeSignature, pixelsPerBeat]);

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
    scrollSyncRef.current!.applyFollowersFromClip(clipEl.scrollLeft, clipEl.scrollTop);
    pendingZoomScroll.current = null;
    prevZoom.current = { pixelsPerBeat, trackRowHeight };
  }, [pixelsPerBeat, trackRowHeight]);

  /** Shows the song from its start to the end of its last clip. */
  const fitSong = useCallback(() => {
    const clipEl = clipScrollRef.current;
    if (!clipEl) return;
    clipEl.scrollLeft = 0;
    scrollSyncRef.current!.applyFollowersFromClip(0, clipEl.scrollTop);
    const fitted = clampPixelsPerBeat(clipEl.clientWidth / songEndBeat(project));
    if (fitted === pixelsPerBeat) return;
    pendingZoomScroll.current = { scrollLeft: 0 };
    setPixelsPerBeat(fitted);
  }, [pixelsPerBeat, project, setPixelsPerBeat]);

  useEffect(() => {
    if (!arrangementReady) return;
    const clipEl = clipScrollRef.current;
    const timelineEl = timelineScrollRef.current;
    if (!clipEl || !timelineEl) return;

    const onClipWheel = (e: WheelEvent) => {
      if (isTimeZoomWheelEvent(e)) {
        e.preventDefault();
        if (isArrangementPointerDragActive()) return;
        horizontalWheelZoomRef.current?.handleWheel(e, clipEl);
        return;
      }

      if (e.altKey) {
        const delta = e.deltaY || e.deltaX;
        if (delta === 0) return;

        e.preventDefault();
        if (isArrangementPointerDragActive()) return;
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
      if (isTimeZoomWheelEvent(e)) {
        e.preventDefault();
        if (isArrangementPointerDragActive()) return;
        horizontalWheelZoomRef.current?.handleWheel(e, timelineEl);
        return;
      }
      applyShiftWheelHorizontalScroll(timelineEl, e);
    };

    clipEl.addEventListener("wheel", onClipWheel, { passive: false, capture: true });
    timelineEl.addEventListener("wheel", onTimelineWheel, { passive: false, capture: true });
    return () => {
      clipEl.removeEventListener("wheel", onClipWheel, { capture: true });
      timelineEl.removeEventListener("wheel", onTimelineWheel, { capture: true });
    };
  }, [arrangementReady, trackRowHeight, setTrackRowHeight]);

  const handleClipScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      const { scrollLeft, scrollTop } = e.currentTarget;
      scrollSyncRef.current!.handleClipScroll(scrollLeft, scrollTop);
    },
    [],
  );

  const handleTimelineScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      scrollSyncRef.current!.handleTimelineScroll(e.currentTarget.scrollLeft);
    },
    [],
  );

  return {
    shellRef,
    pianoRollExpandedHeight,
    pianoRollSizeBounds,
    composerWidth,
    composerDesktopBounds,
    composerMobileHeight,
    composerMobileBounds,
    browserWidth,
    browserDesktopBounds,
    trackHeaderWidth,
    trackHeaderSizeBounds,
    pianoRollHeight,
    setPianoRollPanelHeight,
    setComposerPanelWidth,
    setComposerPanelMobileHeight,
    setBrowserPanelWidth,
    setTrackHeaderPanelWidth,
    previewPianoRollHeight,
    previewComposerPanelWidth,
    previewComposerPanelMobileHeight,
    previewBrowserPanelWidth,
    previewTrackHeaderWidth,
    timelineScrollRef,
    clipScrollRef,
    trackScrollRef,
    revealSelectedTrack,
    fitSong,
    handleClipScroll,
    handleTimelineScroll,
    pixelsPerBeat,
    trackRowHeight,
  };
}
