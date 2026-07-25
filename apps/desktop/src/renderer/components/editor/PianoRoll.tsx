"use client";

import {
  useMemo,
  useCallback,
  useLayoutEffect,
  useRef,
  useEffect,
  useState,
  type CSSProperties,
} from "react";
import { ArrowDownUp, ArrowLeftRight, ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { PanelResizeSeparator } from "./PanelResizeSeparator";
import { ZoomGroup } from "./ZoomGroup";
import { useImperativePlayhead } from "@/hooks/useImperativePlayhead";
import { useProjectStore } from "@/hooks/useProjectStore";
import { usePianoRollZoom } from "@/hooks/usePianoRollZoom";
import { useArrangementSession } from "@/hooks/useArrangementSession";
import {
  createNoteId,
  isPreviewOnlyClip,
  sourceDurationForMidiClip,
  type MidiNote,
} from "@/lib/project";
import {
  PIANO_KEYBOARD_WIDTH,
  PIANO_PITCH_COUNT,
  centeredPianoScrollTop,
  cNoteLabel,
  isBlackKey,
  isCNote,
  midiPitchLabel,
  pianoRollHeight,
  pitchRangeLabel,
  pitchToY,
  pointToPitch,
  projectBeatToClipBeat,
  rowIndexToPitch,
  visiblePianoRollRulerTicks,
} from "@/lib/editor/piano-roll";
import {
  clampScrollOffset,
  computeFittedPianoPixelsPerBeat,
  computeHorizontalZoomScroll,
  computeVerticalZoomScroll,
  pianoRollContentWidth,
  pianoWheelZoomPixelsPerBeat,
  pianoWheelZoomRowHeight,
} from "@/lib/editor/piano-roll-zoom";
import { createCoalescedHorizontalWheelZoom } from "@/lib/editor/wheel-zoom-coalescer";
import {
  getActiveEditingSurface,
  setActiveEditingSurface,
} from "@/lib/editor/active-editing-surface";
import {
  domElementToEditorKeyboardNode,
  shouldHandlePianoRollClipboardKey,
  shouldHandlePianoRollNoteDeleteKey,
} from "@/lib/editor/editor-history-shortcut";
import {
  applyMarqueeSelection,
  buildNoteDragPreviewAtClient,
  buildPastedNotes,
  clientPointToGridContent,
  clipBoundsFromClip,
  deleteSelectedNotes,
  getNotesInMarquee,
  gridContentPointToSnappedBeatPitch,
  hasExceededDragThreshold,
  hitTestNoteEdge,
  isNoOpNoteEdit,
  normalizeContentRect,
  normalizeNotesForClipboard,
  quantizeSelectedNotes,
  setSelectedNotesVelocity,
  type ContentRect,
  type NoteDragMode,
  type PianoRollNoteClipboard,
} from "@/lib/editor/piano-roll-note-edit";
import { snapBeatsForMode, type SnapMode } from "@/lib/editor/clip-edit";
import { resolveClipDragFlushClient } from "@/lib/editor/clip-drag-flush";
import { useHorizontalScrollViewport } from "@/hooks/useHorizontalScrollViewport";
import { useVerticalScrollViewport } from "@/hooks/useVerticalScrollViewport";
import {
  applyShiftWheelHorizontalScroll,
  beatGridBackground,
  beatToPx,
  HORIZONTAL_ZOOM_PREVIEW_INVERSE_SCALE_VAR,
} from "@/lib/editor/zoom";
import { paintNoteDragPreviewStyles } from "@/lib/editor/piano-roll-drag-preview";
import {
  DEFAULT_OVERSCAN_BARS,
  filterNotesInVisibleBeatRange,
  filterNotesInVisiblePitchRange,
  visibleBeatRange,
  visibleIndexRange,
  visiblePitchBandFromRowRange,
} from "@/lib/editor/viewport-window";
import { cn } from "@/lib/utils";

const PIANO_PITCH_OVERSCAN_ROWS = 6;

interface NoteDragState {
  mode: NoteDragMode;
  noteId: string;
  selectedIds: readonly string[];
  startNotes: readonly MidiNote[];
  startClientX: number;
  startClientY: number;
  additive: boolean;
  didDrag: boolean;
  pointerId: number;
  previewNotes: readonly MidiNote[] | null;
  pendingMoveClient: { clientX: number; clientY: number } | null;
  movePreviewRafId: number | null;
  lastClientX: number;
  windowHandlers: {
    move: (event: PointerEvent) => void;
    up: (event: PointerEvent) => void;
    cancel: (event: PointerEvent) => void;
  };
}

interface MarqueeDragState {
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
}

const PIANO_GESTURE_HELP =
  "Shift+wheel scrolls horizontally · Cmd/Ctrl+wheel zooms time · Option/Alt+wheel zooms pitch height";

function snapModeLabel(mode: SnapMode): string {
  switch (mode) {
    case "bar":
      return "Bar";
    case "beat":
      return "Beat";
    case "quarter-beat":
      return "1/4";
    case "off":
      return "Off";
  }
}

function PianoRollPlayhead({
  clipStartBeat,
  clipDurationBeats,
  pixelsPerBeat,
}: {
  clipStartBeat: number;
  clipDurationBeats: number;
  pixelsPerBeat: number;
}) {
  const playheadRef = useRef<HTMLDivElement>(null);
  const mapBeat = useCallback(
    (projectBeat: number) =>
      projectBeatToClipBeat(projectBeat, clipStartBeat, clipDurationBeats),
    [clipDurationBeats, clipStartBeat],
  );
  useImperativePlayhead(playheadRef, { pixelsPerBeat, mapBeat });

  return (
    <div
      ref={playheadRef}
      className="editor-playhead editor-playhead-piano"
      aria-hidden
    />
  );
}

interface PianoRollProps {
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  panelHeight: number;
  onPanelHeightPreview: (height: number) => void;
  onPanelHeightChange: (height: number) => void;
  panelHeightBounds: {
    min: number;
    max: number;
    default: number;
  };
}

export function PianoRoll({
  collapsed,
  onCollapsedChange,
  panelHeight,
  onPanelHeightPreview,
  onPanelHeightChange,
  panelHeightBounds,
}: PianoRollProps) {
  const { project, store, dispatch } = useProjectStore();
  const {
    pixelsPerBeat,
    rowHeight,
    horizontalZoomPercent,
    verticalZoomPercent,
    setPixelsPerBeat,
    setRowHeight,
    zoomHorizontal,
    zoomVertical,
    resetHorizontalZoom,
    resetVerticalZoom,
  } = usePianoRollZoom();
  const { snapMode } = useArrangementSession();
  const gridScrollRef = useRef<HTMLDivElement>(null);
  const gridContentRef = useRef<HTMLDivElement>(null);
  const keyboardScrollRef = useRef<HTMLDivElement>(null);
  const centeredClipIdRef = useRef<string | null | undefined>(undefined);
  const fitClipModeRef = useRef(false);
  const fitClipClipIdRef = useRef<string | null>(null);
  const prevZoom = useRef({ pixelsPerBeat, rowHeight });
  const pendingZoomScroll = useRef<{
    scrollLeft?: number;
    scrollTop?: number;
  } | null>(null);
  const pixelsPerBeatRef = useRef(pixelsPerBeat);
  const setPixelsPerBeatRef = useRef(setPixelsPerBeat);
  const horizontalWheelZoomRef = useRef<ReturnType<
    typeof createCoalescedHorizontalWheelZoom
  > | null>(null);
  const noteDragRef = useRef<NoteDragState | null>(null);
  const marqueeDragRef = useRef<MarqueeDragState | null>(null);
  const suppressGridClickRef = useRef(false);
  const gridPointerRef = useRef<{ x: number; y: number } | null>(null);
  const noteClipboardRef = useRef<PianoRollNoteClipboard | null>(null);
  const noteElementsByIdRef = useRef(new Map<string, HTMLElement>());
  const [draggingNoteIds, setDraggingNoteIds] = useState<readonly string[] | null>(
    null,
  );
  const [marqueeRect, setMarqueeRect] = useState<ContentRect | null>(null);
  const [marqueePreviewNoteIds, setMarqueePreviewNoteIds] = useState<
    readonly string[] | null
  >(null);
  const [velocityDraft, setVelocityDraft] = useState<number | null>(null);

  pixelsPerBeatRef.current = pixelsPerBeat;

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

  setPixelsPerBeatRef.current = applyUserPixelsPerBeat;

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
    },
    [],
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
  }, []);

  const snapBeats = useMemo(
    () => snapBeatsForMode(snapMode, project.timeSignature.beatsPerBar),
    [project.timeSignature.beatsPerBar, snapMode],
  );
  const snapLabel = snapModeLabel(snapMode);

  if (!horizontalWheelZoomRef.current) {
    horizontalWheelZoomRef.current = createCoalescedHorizontalWheelZoom({
      getPixelsPerBeat: () => pixelsPerBeatRef.current,
      setPixelsPerBeat: (value) => setPixelsPerBeatRef.current(value),
      applyWheelDelta: pianoWheelZoomPixelsPerBeat,
      pendingZoomScroll,
      previewZoom: previewHorizontalZoom,
      clearZoomPreview: clearHorizontalZoomPreview,
    });
  }

  const selectedClipContext = useMemo(() => {
    if (project.selection.clipIds.length !== 1) return null;
    const clipId = project.selection.clipIds[0];
    for (const track of project.tracks) {
      if (track.kind !== "midi") continue;
      const clip = track.clips.find((candidate) => candidate.id === clipId);
      if (clip) {
        return { clip, trackId: track.id };
      }
    }
    return null;
  }, [project]);

  const selectedClip = selectedClipContext?.clip ?? null;
  const trackId = selectedClipContext?.trackId ?? null;

  const isPreviewClip = useMemo(() => {
    if (!selectedClip || !trackId) return false;
    return isPreviewOnlyClip(store, trackId, selectedClip.id);
  }, [selectedClip, trackId, store]);

  const isLockedClip = selectedClip?.locked ?? false;
  const isNotesEditable = Boolean(selectedClip && !isPreviewClip && !isLockedClip);

  const selectedSourceDuration = selectedClip ? sourceDurationForMidiClip(selectedClip) : 0;
  const selectedSourceBounds = selectedClip
    ? { startBeat: selectedClip.startBeat, durationBeats: selectedSourceDuration }
    : null;
  const clipPixelWidth = selectedClip
    ? beatToPx(selectedSourceDuration, pixelsPerBeat)
    : 0;
  const { scrollLeft, viewportWidth } = useHorizontalScrollViewport({
    scrollRef: gridScrollRef,
  });
  const { scrollTop: gridScrollTop, viewportHeight: gridViewportHeight } =
    useVerticalScrollViewport({
      scrollRef: gridScrollRef,
      measureKey: `${collapsed}:${rowHeight}`,
    });
  const contentWidth = pianoRollContentWidth(viewportWidth, clipPixelWidth);
  const rollHeight = pianoRollHeight(rowHeight);
  const noteHeight = rowHeight - 2;
  const visiblePitchRange = useMemo(
    () =>
      visibleIndexRange(
        gridScrollTop,
        gridViewportHeight,
        rowHeight,
        PIANO_PITCH_COUNT,
        PIANO_PITCH_OVERSCAN_ROWS,
      ),
    [gridScrollTop, gridViewportHeight, rowHeight],
  );
  const visiblePitches = useMemo(() => {
    const pitches: number[] = [];
    for (
      let row = visiblePitchRange.startIndex;
      row < visiblePitchRange.endIndex;
      row += 1
    ) {
      pitches.push(rowIndexToPitch(row));
    }
    return pitches;
  }, [visiblePitchRange.endIndex, visiblePitchRange.startIndex]);
  const isDisabled = !selectedClip;
  const selectedNoteIds = project.selection.noteIds;
  const displaySelectedNoteIds = marqueePreviewNoteIds ?? selectedNoteIds;
  const selectedClipNoteIds = useMemo(() => {
    if (!selectedClip) return [];
    const clipNoteIds = new Set(selectedClip.notes.map((note) => note.id));
    return selectedNoteIds.filter((noteId) => clipNoteIds.has(noteId));
  }, [selectedClip, selectedNoteIds]);
  const editableSelectedCount =
    isNotesEditable ? selectedClipNoteIds.length : 0;
  const selectedClipNotes = useMemo(() => {
    if (!selectedClip || selectedClipNoteIds.length === 0) return [];
    const selected = new Set(selectedClipNoteIds);
    return selectedClip.notes.filter((note) => selected.has(note.id));
  }, [selectedClip, selectedClipNoteIds]);
  const selectedVelocity = useMemo(() => {
    if (selectedClipNotes.length === 0) {
      return { value: null, sliderValue: 90 };
    }
    const first = selectedClipNotes[0]?.velocity ?? 90;
    const isMixed = selectedClipNotes.some((note) => note.velocity !== first);
    if (!isMixed) return { value: first, sliderValue: first };
    const average =
      selectedClipNotes.reduce((sum, note) => sum + note.velocity, 0) /
      selectedClipNotes.length;
    return { value: null, sliderValue: Math.round(average) };
  }, [selectedClipNotes]);
  const velocityControlValue = velocityDraft ?? selectedVelocity.sliderValue;
  const velocityReadout =
    velocityDraft ?? selectedVelocity.value ?? (selectedClipNotes.length > 0 ? "Mixed" : "--");
  const canQuantizeSelectedNotes = editableSelectedCount > 0 && snapBeats !== null;
  const displayNotes = selectedClip?.notes ?? [];
  const beatGridStyle = useMemo(
    () => ({ backgroundImage: beatGridBackground(pixelsPerBeat) }),
    [pixelsPerBeat],
  );
  const rulerTicks = useMemo(() => {
    if (!selectedClip) return [];
    const overscanBeats =
      DEFAULT_OVERSCAN_BARS * project.timeSignature.beatsPerBar;
    return visiblePianoRollRulerTicks({
      clipStartBeat: selectedClip.startBeat,
      clipDurationBeats: selectedSourceDuration,
      scrollLeft,
      viewportWidth,
      pixelsPerBeat,
      beatsPerBar: project.timeSignature.beatsPerBar,
      overscanBeats,
    });
  }, [
    pixelsPerBeat,
    project.timeSignature.beatsPerBar,
    scrollLeft,
    selectedClip,
    selectedSourceDuration,
    viewportWidth,
  ]);
  const visibleNotes = useMemo(() => {
    if (!selectedClip) return displayNotes;
    const overscanBeats =
      DEFAULT_OVERSCAN_BARS * project.timeSignature.beatsPerBar;
    const { startBeat, endBeat } = visibleBeatRange(
      scrollLeft,
      viewportWidth,
      pixelsPerBeat,
      overscanBeats,
      selectedSourceDuration,
    );
    const alwaysVisibleNoteIds = new Set(displaySelectedNoteIds);
    if (draggingNoteIds) {
      for (const noteId of draggingNoteIds) {
        alwaysVisibleNoteIds.add(noteId);
      }
    }
    const beatFiltered = filterNotesInVisibleBeatRange(
      displayNotes,
      selectedClip.startBeat,
      startBeat,
      endBeat,
      alwaysVisibleNoteIds,
    );
    const pitchBand = visiblePitchBandFromRowRange(
      visiblePitchRange.startIndex,
      visiblePitchRange.endIndex,
      rowIndexToPitch,
    );
    if (!pitchBand) return beatFiltered;
    return filterNotesInVisiblePitchRange(
      beatFiltered,
      pitchBand.minPitch,
      pitchBand.maxPitch,
      alwaysVisibleNoteIds,
    );
  }, [
    displayNotes,
    displaySelectedNoteIds,
    draggingNoteIds,
    pixelsPerBeat,
    project.timeSignature.beatsPerBar,
    scrollLeft,
    selectedClip,
    selectedSourceDuration,
    viewportWidth,
    visiblePitchRange.endIndex,
    visiblePitchRange.startIndex,
  ]);

  const syncKeyboardScroll = useCallback((scrollTop: number) => {
    if (keyboardScrollRef.current) {
      keyboardScrollRef.current.scrollTop = scrollTop;
    }
  }, []);

  const clampGridScroll = useCallback(
    (scrollLeft: number, scrollTop: number) => {
      const grid = gridScrollRef.current;
      if (!grid) return { scrollLeft, scrollTop };
      return {
        scrollLeft: clampScrollOffset(scrollLeft, contentWidth, grid.clientWidth),
        scrollTop: clampScrollOffset(scrollTop, rollHeight, grid.clientHeight),
      };
    },
    [contentWidth, rollHeight],
  );

  useLayoutEffect(() => {
    const clipId = selectedClip?.id ?? null;
    if (fitClipClipIdRef.current !== clipId) {
      fitClipClipIdRef.current = clipId;
      fitClipModeRef.current = clipId !== null;
    }
  }, [selectedClip?.id]);

  useLayoutEffect(() => {
    if (!fitClipModeRef.current || !selectedClip || viewportWidth <= 0) return;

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
  }, [panelHeight, rollHeight, contentWidth, clampGridScroll, syncKeyboardScroll]);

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
    pixelsPerBeat,
    rowHeight,
    clampGridScroll,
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
  }, [selectedClip, rowHeight, clampGridScroll, syncKeyboardScroll]);

  const handleGridScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      syncKeyboardScroll(e.currentTarget.scrollTop);
    },
    [syncKeyboardScroll],
  );

  useLayoutEffect(() => {
    horizontalWheelZoomRef.current?.syncPixelsPerBeat(pixelsPerBeat);
  }, [pixelsPerBeat]);

  useEffect(
    () => () => horizontalWheelZoomRef.current?.dispose(),
    [],
  );

  useEffect(() => {
    const gridEl = gridScrollRef.current;
    if (!gridEl) return;

    const onGridWheel = (e: WheelEvent) => {
      if (e.metaKey || e.ctrlKey) {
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

    gridEl.addEventListener("wheel", onGridWheel, { passive: false });
    return () => {
      gridEl.removeEventListener("wheel", onGridWheel);
    };
  }, [rowHeight, setRowHeight]);

  useEffect(() => {
    return () => {
      const drag = noteDragRef.current;
      if (drag) {
        if (drag.movePreviewRafId !== null) {
          window.cancelAnimationFrame(drag.movePreviewRafId);
        }
        window.removeEventListener("pointermove", drag.windowHandlers.move);
        window.removeEventListener("pointerup", drag.windowHandlers.up);
        window.removeEventListener("pointercancel", drag.windowHandlers.cancel);
        noteDragRef.current = null;
      }

      const marquee = marqueeDragRef.current;
      if (marquee) {
        if (marquee.rafId !== null) {
          window.cancelAnimationFrame(marquee.rafId);
        }
        window.removeEventListener("pointermove", marquee.windowHandlers.move);
        window.removeEventListener("pointerup", marquee.windowHandlers.up);
        window.removeEventListener(
          "pointercancel",
          marquee.windowHandlers.cancel,
        );
        marqueeDragRef.current = null;
      }
    };
  }, []);

  const commitClipNotes = useCallback(
    (notes: readonly MidiNote[]) => {
      if (!selectedClip || !trackId || !isNotesEditable) return;
      dispatch({
        type: "COMMIT_PATCHES",
        patches: [
          {
            type: "setMidiClipNotes",
            trackId,
            clipId: selectedClip.id,
            notes,
          },
        ],
      });
    },
    [dispatch, isNotesEditable, selectedClip, trackId],
  );

  useEffect(() => {
    setVelocityDraft(null);
  }, [selectedClip?.id, selectedClipNoteIds]);

  const commitSelectedVelocity = useCallback(
    (velocity: number) => {
      if (
        !selectedClip ||
        !trackId ||
        !isNotesEditable ||
        selectedClipNoteIds.length === 0
      ) {
        return;
      }
      const notes = setSelectedNotesVelocity(
        selectedClip.notes,
        selectedClipNoteIds,
        velocity,
      );
      if (isNoOpNoteEdit(selectedClip.notes, notes)) return;
      commitClipNotes(notes);
    },
    [
      commitClipNotes,
      isNotesEditable,
      selectedClip,
      selectedClipNoteIds,
      trackId,
    ],
  );

  const commitVelocityDraft = useCallback(() => {
    if (velocityDraft === null) return;
    commitSelectedVelocity(velocityDraft);
    setVelocityDraft(null);
  }, [commitSelectedVelocity, velocityDraft]);

  const handleQuantizeSelectedNotes = useCallback(() => {
    if (
      !selectedClip ||
      !trackId ||
      !isNotesEditable ||
      selectedClipNoteIds.length === 0 ||
      snapBeats === null
    ) {
      return;
    }
    const notes = quantizeSelectedNotes(
      selectedClip.notes,
      selectedClipNoteIds,
      snapBeats,
      clipBoundsFromClip(selectedSourceBounds ?? selectedClip),
    );
    if (isNoOpNoteEdit(selectedClip.notes, notes)) return;
    commitClipNotes(notes);
  }, [
    commitClipNotes,
    isNotesEditable,
    selectedClip,
    selectedClipNoteIds,
    selectedSourceBounds,
    snapBeats,
    trackId,
  ]);

  const handleNoteSelection = useCallback(
    (noteId: string, additive: boolean) => {
      if (!selectedClip || isPreviewClip) return;
      const noteIds = additive
        ? selectedNoteIds.includes(noteId)
          ? selectedNoteIds.filter((id) => id !== noteId)
          : [...selectedNoteIds, noteId]
        : [noteId];
      dispatch({
        type: "SET_SELECTION",
        selection: { ...project.selection, noteIds },
      });
    },
    [dispatch, project.selection, selectedClip, isPreviewClip, selectedNoteIds],
  );

  const updateGridPointer = useCallback((clientX: number, clientY: number) => {
    const grid = gridContentRef.current;
    if (!grid) return;
    const rect = grid.getBoundingClientRect();
    gridPointerRef.current = clientPointToGridContent({
      clientX,
      clientY,
      gridRect: rect,
    });
  }, []);

  const handleCopySelectedNotes = useCallback(() => {
    if (!selectedClip || !isNotesEditable || selectedClipNoteIds.length === 0) {
      return;
    }
    const selectedNotes = selectedClip.notes.filter((note) =>
      selectedClipNoteIds.includes(note.id),
    );
    noteClipboardRef.current = normalizeNotesForClipboard(selectedNotes);
  }, [isNotesEditable, selectedClip, selectedClipNoteIds]);

  const handlePasteNotes = useCallback(() => {
    const clipboard = noteClipboardRef.current;
    const pointer = gridPointerRef.current;
    if (!selectedClip || !trackId || !isNotesEditable || !clipboard || !pointer) {
      return;
    }

    const { beat, pitch } = gridContentPointToSnappedBeatPitch({
      x: pointer.x,
      y: pointer.y,
      clipStartBeat: selectedClip.startBeat,
      clipDurationBeats: selectedSourceDuration,
      pixelsPerBeat,
      rowHeight,
      snapBeats,
    });
    const pasted = buildPastedNotes({
      clipboard,
      anchorBeat: beat,
      anchorPitch: pitch,
      bounds: clipBoundsFromClip(selectedSourceBounds ?? selectedClip),
    }).map((note) => ({
      ...note,
      id: createNoteId(),
    }));

    if (pasted.length === 0) return;

    commitClipNotes([...selectedClip.notes, ...pasted]);
    dispatch({
      type: "SET_SELECTION",
      selection: {
        ...project.selection,
        noteIds: pasted.map((note) => note.id),
      },
    });
  }, [
    commitClipNotes,
    dispatch,
    isNotesEditable,
    pixelsPerBeat,
    project.selection,
    rowHeight,
    selectedClip,
    selectedSourceBounds,
    selectedSourceDuration,
    snapBeats,
    trackId,
  ]);

  const handleDeleteSelectedNotes = useCallback(() => {
    if (
      !selectedClip ||
      !trackId ||
      !isNotesEditable ||
      selectedClipNoteIds.length === 0
    ) {
      return;
    }
    const notes = deleteSelectedNotes(selectedClip.notes, selectedClipNoteIds);
    if (isNoOpNoteEdit(selectedClip.notes, notes)) return;
    commitClipNotes(notes);
    dispatch({
      type: "SET_SELECTION",
      selection: { ...project.selection, noteIds: [] },
    });
  }, [
    commitClipNotes,
    dispatch,
    isNotesEditable,
    project.selection,
    selectedClip,
    selectedClipNoteIds,
    trackId,
  ]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;

      const target = domElementToEditorKeyboardNode(
        event.target instanceof Element ? event.target : null,
      );

      const clipboardAction = shouldHandlePianoRollClipboardKey({
        key: event.key,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
        repeat: event.repeat,
        target,
        activeEditingSurface: getActiveEditingSurface(),
        hasEditableClip: Boolean(selectedClip && trackId),
        isPreviewClip,
        isLockedClip,
        hasNoteSelection: selectedClipNoteIds.length > 0,
        hasClipboard: noteClipboardRef.current !== null,
        hasGridPointer: gridPointerRef.current !== null,
      });
      if (clipboardAction) {
        event.preventDefault();
        if (clipboardAction === "copy") {
          handleCopySelectedNotes();
        } else {
          handlePasteNotes();
        }
        return;
      }

      if (
        !shouldHandlePianoRollNoteDeleteKey({
          key: event.key,
          metaKey: event.metaKey,
          ctrlKey: event.ctrlKey,
          altKey: event.altKey,
          repeat: event.repeat,
          target,
          activeEditingSurface: getActiveEditingSurface(),
          isPreviewClip,
          isLockedClip,
          hasNoteSelection: selectedClipNoteIds.length > 0,
        })
      ) {
        return;
      }
      event.preventDefault();
      handleDeleteSelectedNotes();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    handleCopySelectedNotes,
    handleDeleteSelectedNotes,
    handlePasteNotes,
    isLockedClip,
    isPreviewClip,
    selectedClip,
    selectedClipNoteIds.length,
    trackId,
  ]);

  const paintImperativeNoteDragPreview = useCallback(
    (notes: readonly MidiNote[], selectedIds: readonly string[]) => {
      if (!selectedClip) return;
      paintNoteDragPreviewStyles({
        notes,
        selectedIds,
        clipStartBeat: selectedClip.startBeat,
        pixelsPerBeat,
        rowHeight,
        noteElementsById: noteElementsByIdRef.current,
      });
    },
    [pixelsPerBeat, rowHeight, selectedClip],
  );

  const applyNoteDragPreview = useCallback(
    (drag: NoteDragState, clientX: number, clientY: number) => {
      if (!selectedClip) return;
      drag.lastClientX = clientX;
      const nextNotes = buildNoteDragPreviewAtClient({
        startNotes: drag.startNotes,
        mode: drag.mode,
        grabbedNoteId: drag.noteId,
        selectedIds: drag.selectedIds,
        startClientX: drag.startClientX,
        startClientY: drag.startClientY,
        clientX,
        clientY,
        pixelsPerBeat,
        rowHeight,
        bounds: clipBoundsFromClip(selectedSourceBounds ?? selectedClip),
        snapBeats,
      });
      drag.previewNotes = nextNotes;
      // Keep preview in the drag ref for commit; paint DOM so React does not re-render the roll.
      paintImperativeNoteDragPreview(nextNotes, drag.selectedIds);
    },
    [
      paintImperativeNoteDragPreview,
      pixelsPerBeat,
      rowHeight,
      selectedClip,
      selectedSourceBounds,
      snapBeats,
    ],
  );

  const queueNoteDragPreview = useCallback(
    (drag: NoteDragState, clientX: number, clientY: number) => {
      drag.pendingMoveClient = { clientX, clientY };
      if (drag.movePreviewRafId !== null) return;

      drag.movePreviewRafId = window.requestAnimationFrame(() => {
        drag.movePreviewRafId = null;
        const pending = drag.pendingMoveClient;
        drag.pendingMoveClient = null;
        if (!pending) return;
        applyNoteDragPreview(drag, pending.clientX, pending.clientY);
      });
    },
    [applyNoteDragPreview],
  );

  const finishNoteDrag = useCallback(
    (
      pointerId: number,
      commit: boolean,
      finalClientX?: number,
      finalClientY?: number,
    ) => {
      const drag = noteDragRef.current;
      if (!drag || drag.pointerId !== pointerId) return;

      const handlers = drag.windowHandlers;
      window.removeEventListener("pointermove", handlers.move);
      window.removeEventListener("pointerup", handlers.up);
      window.removeEventListener("pointercancel", handlers.cancel);
      if (drag.movePreviewRafId !== null) {
        window.cancelAnimationFrame(drag.movePreviewRafId);
        drag.movePreviewRafId = null;
      }

      if (drag.didDrag && commit) {
        const flushed = resolveClipDragFlushClient(
          finalClientX,
          finalClientY,
          drag.pendingMoveClient,
          drag.lastClientX,
          drag.startClientY,
        );
        drag.pendingMoveClient = null;
        applyNoteDragPreview(drag, flushed.clientX, flushed.clientY);
      } else {
        drag.pendingMoveClient = null;
      }

      if (drag.didDrag) {
        suppressGridClickRef.current = true;
        window.setTimeout(() => {
          suppressGridClickRef.current = false;
        }, 0);
        if (
          commit &&
          drag.previewNotes &&
          !isNoOpNoteEdit(drag.startNotes, drag.previewNotes)
        ) {
          commitClipNotes(drag.previewNotes);
        } else {
          // Restore baseline geometry. React may skip style writes when props are unchanged.
          paintImperativeNoteDragPreview(drag.startNotes, drag.selectedIds);
        }
      } else if (!drag.didDrag) {
        handleNoteSelection(drag.noteId, drag.additive);
      }

      noteDragRef.current = null;
      setDraggingNoteIds(null);
    },
    [
      applyNoteDragPreview,
      commitClipNotes,
      handleNoteSelection,
      paintImperativeNoteDragPreview,
    ],
  );

  const applyMarqueeAtClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      const marquee = marqueeDragRef.current;
      const grid = gridContentRef.current;
      if (!marquee || !grid || !selectedClip) return;

      const rect = grid.getBoundingClientRect();
      const { x, y } = clientPointToGridContent({
        clientX,
        clientY,
        gridRect: rect,
      });
      gridPointerRef.current = { x, y };

      const nextRect = normalizeContentRect(
        marquee.startX,
        marquee.startY,
        x,
        y,
        { width: contentWidth, height: rollHeight },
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
    [contentWidth, pixelsPerBeat, rollHeight, rowHeight, selectedClip],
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
        if (commit && selectedClip && !isPreviewClip) {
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
      isPreviewClip,
      project.selection,
      selectedClip,
    ],
  );

  const handleNotePointerDown = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>, noteId: string) => {
      if (!selectedClip || isPreviewClip || event.button !== 0) return;
      event.stopPropagation();
      event.preventDefault();

      if (isLockedClip) {
        handleNoteSelection(noteId, event.metaKey || event.ctrlKey);
        return;
      }

      const isSelected = selectedNoteIds.includes(noteId);
      const nextSelectedIds = isSelected ? selectedNoteIds : [noteId];
      if (!isSelected) {
        dispatch({
          type: "SET_SELECTION",
          selection: { ...project.selection, noteIds: [noteId] },
        });
      }

      const noteRect = event.currentTarget.getBoundingClientRect();
      const mode = hitTestNoteEdge(
        event.clientX - noteRect.left,
        noteRect.width,
      );

      const dragState: NoteDragState = {
        mode,
        noteId,
        selectedIds: nextSelectedIds,
        startNotes: selectedClip.notes,
        startClientX: event.clientX,
        startClientY: event.clientY,
        additive: event.metaKey || event.ctrlKey,
        didDrag: false,
        pointerId: event.pointerId,
        previewNotes: null,
        pendingMoveClient: null,
        movePreviewRafId: null,
        lastClientX: event.clientX,
        windowHandlers: {
          move: () => {},
          up: () => {},
          cancel: () => {},
        },
      };

      dragState.windowHandlers = {
        move: (pointerEvent: PointerEvent) => {
          if (
            noteDragRef.current?.pointerId !== pointerEvent.pointerId ||
            !selectedClip
          ) {
            return;
          }

          const activeDrag = noteDragRef.current;
          const deltaXPx = pointerEvent.clientX - activeDrag.startClientX;
          const deltaYPx = pointerEvent.clientY - activeDrag.startClientY;
          if (
            !activeDrag.didDrag &&
            hasExceededDragThreshold(deltaXPx, deltaYPx)
          ) {
            activeDrag.didDrag = true;
          }
          if (!activeDrag.didDrag) return;

          queueNoteDragPreview(
            activeDrag,
            pointerEvent.clientX,
            pointerEvent.clientY,
          );
        },
        up: (pointerEvent: PointerEvent) => {
          finishNoteDrag(
            pointerEvent.pointerId,
            true,
            pointerEvent.clientX,
            pointerEvent.clientY,
          );
        },
        cancel: (pointerEvent: PointerEvent) => {
          finishNoteDrag(pointerEvent.pointerId, false);
        },
      };

      noteDragRef.current = dragState;
      setDraggingNoteIds(nextSelectedIds);
      event.currentTarget.setPointerCapture(event.pointerId);
      window.addEventListener("pointermove", dragState.windowHandlers.move);
      window.addEventListener("pointerup", dragState.windowHandlers.up);
      window.addEventListener("pointercancel", dragState.windowHandlers.cancel);
    },
    [
      dispatch,
      finishNoteDrag,
      handleNoteSelection,
      isLockedClip,
      isPreviewClip,
      queueNoteDragPreview,
      project.selection,
      selectedClip,
      selectedNoteIds,
    ],
  );

  const handleGridPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!selectedClip || isPreviewClip || event.button !== 0) return;
      if (noteDragRef.current || marqueeDragRef.current) return;

      const rect = event.currentTarget.getBoundingClientRect();
      const { x, y } = clientPointToGridContent({
        clientX: event.clientX,
        clientY: event.clientY,
        gridRect: rect,
      });
      updateGridPointer(event.clientX, event.clientY);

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

          const deltaXPx =
            pointerEvent.clientX - activeMarquee.startClientX;
          const deltaYPx =
            pointerEvent.clientY - activeMarquee.startClientY;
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
      isPreviewClip,
      selectedClip,
      selectedNoteIds,
      updateGridPointer,
    ],
  );

  const handleGridPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      updateGridPointer(event.clientX, event.clientY);
    },
    [updateGridPointer],
  );

  const handleGridClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!selectedClip || !isNotesEditable) return;
      if (suppressGridClickRef.current) {
        suppressGridClickRef.current = false;
        return;
      }
      if (!trackId) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const beat = selectedClip.startBeat + x / pixelsPerBeat;
      const pitch = pointToPitch(y, rowHeight);
      const defaultDurationBeats = 0.5;
      const snappedRawBeat =
        snapBeats === null || snapBeats <= 0
          ? beat
          : Math.round(beat / snapBeats) * snapBeats;
      const maxStartBeat = Math.max(
        selectedClip.startBeat,
        selectedClip.startBeat + selectedSourceDuration - defaultDurationBeats,
      );
      const snappedBeat = Math.min(
        maxStartBeat,
        Math.max(selectedClip.startBeat, snappedRawBeat),
      );

      const newNote: MidiNote = {
        id: createNoteId(),
        pitch,
        startBeat: snappedBeat,
        durationBeats: defaultDurationBeats,
        velocity: 90,
      };

      commitClipNotes([...selectedClip.notes, newNote]);
      dispatch({
        type: "SET_SELECTION",
        selection: {
          ...project.selection,
          noteIds: [newNote.id],
        },
      });
    },
    [
      commitClipNotes,
      dispatch,
      isNotesEditable,
      project.selection,
      selectedClip,
      selectedSourceDuration,
      pixelsPerBeat,
      rowHeight,
      snapBeats,
      trackId,
    ],
  );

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

  return (
    <div
      className={cn(
        "editor-piano-roll",
        isDisabled && "is-disabled",
        collapsed && "is-collapsed",
      )}
      role="region"
      aria-label="Piano roll"
      onPointerDownCapture={() => {
        setActiveEditingSurface("piano-roll");
      }}
    >
      {!collapsed && (
        <PanelResizeSeparator
          orientation="horizontal"
          value={panelHeight}
          min={panelHeightBounds.min}
          max={panelHeightBounds.max}
          defaultValue={panelHeightBounds.default}
          onChange={onPanelHeightPreview}
          onCommit={onPanelHeightChange}
          className="editor-resize-handle-piano"
          label="Resize piano roll. Drag up to expand, down to shrink. Double-click to reset."
        />
      )}

      <div className="editor-piano-roll-header">
        <div className="flex min-w-0 items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="h-6 w-6 shrink-0"
                onClick={() => onCollapsedChange(!collapsed)}
                aria-label={collapsed ? "Expand piano roll" : "Collapse piano roll"}
                aria-expanded={!collapsed}
                aria-pressed={!collapsed}
              >
                {collapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {collapsed ? "Expand piano roll" : "Collapse piano roll"}
            </TooltipContent>
          </Tooltip>
          <span className="editor-detail-mode">
            <span>Detail</span>
            <strong>Piano Roll</strong>
          </span>
          <span className="truncate text-xs font-medium">
            {selectedClip ? selectedClip.name : "No MIDI clip selected"}
          </span>
          {selectedClip && (
            <span className="editor-detail-meta">
              {selectedClip.notes.length} notes
              {!collapsed && isPreviewClip ? " · preview (read-only)" : ""}
              {!collapsed && !isPreviewClip && isLockedClip ? " · locked (read-only)" : ""}
            </span>
          )}
        </div>
        {!collapsed && (
          <div className="flex shrink-0 items-center gap-2">
            {editableSelectedCount > 0 && (
              <>
                <label className="editor-piano-roll-velocity">
                  <span>Vel</span>
                  <input
                    type="range"
                    min={1}
                    max={127}
                    step={1}
                    value={velocityControlValue}
                    onChange={(event) =>
                      setVelocityDraft(Number(event.currentTarget.value))
                    }
                    onPointerUp={commitVelocityDraft}
                    onKeyUp={(event) => {
                      if (event.key === "Enter") commitVelocityDraft();
                    }}
                    onBlur={commitVelocityDraft}
                    aria-label={`Velocity for ${editableSelectedCount} selected note${editableSelectedCount === 1 ? "" : "s"}`}
                  />
                  <span className="font-mono tabular-nums">{velocityReadout}</span>
                </label>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-[0.6875rem] text-muted-foreground"
                      onClick={handleQuantizeSelectedNotes}
                      disabled={!canQuantizeSelectedNotes}
                      aria-label={`Quantize ${editableSelectedCount} selected note${editableSelectedCount === 1 ? "" : "s"} to ${snapLabel}`}
                    >
                      Quantize
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    {snapBeats === null
                      ? "Enable snap to quantize selected notes"
                      : `Quantize selected notes to ${snapLabel}`}
                  </TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="h-6 w-6 text-muted-foreground hover:text-destructive"
                      onClick={handleDeleteSelectedNotes}
                      aria-label={`Delete ${editableSelectedCount} selected note${editableSelectedCount === 1 ? "" : "s"}`}
                    >
                      <Trash2 size={12} />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    Delete {editableSelectedCount} selected note
                    {editableSelectedCount === 1 ? "" : "s"}
                  </TooltipContent>
                </Tooltip>
              </>
            )}
            <ZoomGroup
              label="Time"
              icon={<ArrowLeftRight size={12} />}
              percent={horizontalZoomPercent}
              onZoomIn={() => handleZoomHorizontal("in")}
              onZoomOut={() => handleZoomHorizontal("out")}
              onReset={handleResetTimeZoom}
              tooltip={`Time zoom · ${PIANO_GESTURE_HELP}`}
            />
            <ZoomGroup
              label="Pitch height"
              icon={<ArrowDownUp size={12} />}
              percent={verticalZoomPercent}
              onZoomIn={() => zoomVertical("in")}
              onZoomOut={() => zoomVertical("out")}
              onReset={resetVerticalZoom}
              tooltip={`Pitch height zoom · ${PIANO_GESTURE_HELP}`}
            />
            <span className="editor-detail-meta font-mono tabular-nums">
              {pitchRangeLabel()} · Snap {snapLabel}
            </span>
          </div>
        )}
      </div>

      {!collapsed && isPreviewClip && (
        <p className="editor-detail-notice is-warning">
          Apply or reject the preview to edit notes in this clip.
        </p>
      )}

      {!collapsed && !isPreviewClip && isLockedClip && (
        <p className="editor-detail-notice">
          This clip is locked. Notes are read-only, but you can still view and select them.
        </p>
      )}

      <div
        className="editor-piano-roll-body"
        hidden={collapsed}
        inert={collapsed}
      >
        <div
          className="editor-piano-roll-ruler-gutter"
          style={{ width: PIANO_KEYBOARD_WIDTH }}
          aria-hidden
        />

        <div className="editor-piano-roll-ruler-scroll" aria-hidden>
          <div
            className={cn(
              "editor-piano-roll-ruler",
              !selectedClip && "is-empty",
            )}
            style={{
              width: contentWidth,
              transform: `translateX(${-scrollLeft}px)`,
              backgroundImage: beatGridStyle.backgroundImage,
            }}
          >
            {selectedClip &&
              rulerTicks.map((tick) => (
                <div
                  key={tick.barNumber}
                  className="editor-piano-roll-ruler-tick"
                  style={{ left: beatToPx(tick.localBeat, pixelsPerBeat) }}
                >
                  <span>{tick.barNumber}</span>
                </div>
              ))}
          </div>
        </div>

        <div
          ref={keyboardScrollRef}
          className="editor-piano-keyboard-scroll"
          style={{ width: PIANO_KEYBOARD_WIDTH }}
          aria-hidden
        >
          <div className="editor-piano-keyboard" style={{ height: rollHeight }}>
            {visiblePitches.map((pitch) => {
              const black = isBlackKey(pitch);
              const label = cNoteLabel(pitch);
              return (
                <div
                  key={pitch}
                  className={cn(
                    "editor-piano-key",
                    black ? "is-black" : "is-white",
                    isCNote(pitch) && "is-c-note",
                  )}
                  style={{
                    top: pitchToY(pitch, rowHeight),
                    height: rowHeight,
                  }}
                >
                  {label && <span className="editor-piano-key-label">{label}</span>}
                </div>
              );
            })}
          </div>
        </div>

        <div
          ref={gridScrollRef}
          className={cn(
            "editor-piano-roll-grid-scroll editor-scrollbar",
            !isNotesEditable && "is-read-only",
          )}
          onScroll={handleGridScroll}
          title={`Scroll: trackpad or wheel · ${PIANO_GESTURE_HELP}`}
        >
          <div
            ref={gridContentRef}
            className="editor-piano-roll-grid"
            style={{
              width: contentWidth,
              height: rollHeight,
            }}
            onPointerDown={
              isDisabled || isPreviewClip ? undefined : handleGridPointerDown
            }
            onPointerMove={
              isDisabled || isPreviewClip ? undefined : handleGridPointerMove
            }
            onClick={isDisabled || !isNotesEditable ? undefined : handleGridClick}
          >
            {visiblePitches.map((pitch) => (
              <div
                key={pitch}
                className={cn(
                  "editor-piano-roll-lane",
                  isBlackKey(pitch) ? "is-black" : "is-white",
                  isCNote(pitch) && "is-c-note",
                )}
                style={{
                  top: pitchToY(pitch, rowHeight),
                  height: rowHeight,
                }}
              />
            ))}
            <div
              className="editor-piano-roll-beat-grid"
              style={beatGridStyle}
              aria-hidden
            />
            {selectedClip && clipPixelWidth < contentWidth && (
              <div
                className="editor-piano-roll-post-roll"
                style={{
                  left: clipPixelWidth,
                  width: contentWidth - clipPixelWidth,
                }}
                aria-hidden
              />
            )}
            {selectedClip && (
              <PianoRollPlayhead
                clipStartBeat={selectedClip.startBeat}
                clipDurationBeats={selectedSourceDuration}
                pixelsPerBeat={pixelsPerBeat}
              />
            )}
            {marqueeRect && (
              <div
                className="editor-piano-roll-marquee"
                style={{
                  left: marqueeRect.left,
                  top: marqueeRect.top,
                  width: marqueeRect.right - marqueeRect.left,
                  height: marqueeRect.bottom - marqueeRect.top,
                }}
                aria-hidden
              />
            )}
            {selectedClip &&
              visibleNotes.map((note) => {
                const relBeat = note.startBeat - selectedClip.startBeat;
                const isSelected = displaySelectedNoteIds.includes(note.id);
                const noteWidth = Math.max(
                  beatToPx(note.durationBeats, pixelsPerBeat),
                  6,
                );
                const noteLabel = midiPitchLabel(note.pitch);
                const showNoteLabel = noteWidth >= 20 && noteHeight >= 10;
                const isDragging = draggingNoteIds?.includes(note.id) ?? false;
                return (
                  <button
                    key={note.id}
                    type="button"
                    ref={(element) => {
                      if (element) {
                        noteElementsByIdRef.current.set(note.id, element);
                      } else {
                        noteElementsByIdRef.current.delete(note.id);
                      }
                    }}
                    className={cn(
                      "editor-note",
                      isSelected && "is-selected",
                      isDragging && "is-dragging",
                    )}
                    style={{
                      left: beatToPx(relBeat, pixelsPerBeat),
                      width: noteWidth,
                      top: pitchToY(note.pitch, rowHeight) + 1,
                      height: noteHeight,
                      "--note-velocity-mix": `${Math.max(
                        35,
                        Math.round((note.velocity / 127) * 100),
                      )}%`,
                    } as CSSProperties}
                    onPointerDown={
                      isPreviewClip
                        ? undefined
                        : (event) => handleNotePointerDown(event, note.id)
                    }
                    onPointerMove={
                      isPreviewClip || isLockedClip
                        ? undefined
                        : (event) => {
                            if (noteDragRef.current) return;
                            const rect =
                              event.currentTarget.getBoundingClientRect();
                            const mode = hitTestNoteEdge(
                              event.clientX - rect.left,
                              rect.width,
                            );
                            event.currentTarget.dataset.dragMode = mode;
                          }
                    }
                    onPointerLeave={
                      isPreviewClip || isLockedClip
                        ? undefined
                        : (event) => {
                            delete event.currentTarget.dataset.dragMode;
                          }
                    }
                    onClick={(event) => {
                      event.stopPropagation();
                      suppressGridClickRef.current = false;
                    }}
                    aria-pressed={isSelected}
                    aria-label={`Note ${noteLabel}, beat ${relBeat.toFixed(2)}, duration ${note.durationBeats} beats`}
                    tabIndex={
                      isDisabled || isPreviewClip ? -1 : isSelected ? 0 : -1
                    }
                  >
                    {isSelected && isNotesEditable && (
                      <>
                        <span className="editor-note-grip is-start" aria-hidden />
                        <span className="editor-note-grip is-end" aria-hidden />
                      </>
                    )}
                    {showNoteLabel && (
                      <span className="editor-note-label" aria-hidden>
                        {noteLabel}
                      </span>
                    )}
                  </button>
                );
              })}
          </div>
        </div>

        {isDisabled && (
          <div className="editor-piano-roll-overlay" aria-hidden>
            <p className="text-xs text-muted-foreground">
              Select a MIDI clip to edit notes
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
