"use client";

import {
  useMemo,
  useCallback,
  useLayoutEffect,
  useRef,
  useEffect,
  useState,
} from "react";
import { ArrowDownUp, ArrowLeftRight, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { PanelResizeSeparator } from "./PanelResizeSeparator";
import { ZoomGroup } from "./ZoomGroup";
import { usePlaybackBeat } from "@/hooks/usePlaybackBeat";
import { useProjectStore } from "@/hooks/useProjectStore";
import { usePianoRollZoom } from "@/hooks/usePianoRollZoom";
import { createNoteId, findMidiClip, isPreviewOnlyClip, type MidiNote } from "@/lib/project";
import {
  PIANO_KEYBOARD_WIDTH,
  PIANO_SNAP_BEATS,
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
} from "@/lib/editor/piano-roll";
import {
  clampScrollOffset,
  computeHorizontalZoomScroll,
  computeVerticalZoomScroll,
  pianoWheelZoomPixelsPerBeat,
  pianoWheelZoomRowHeight,
} from "@/lib/editor/piano-roll-zoom";
import { createCoalescedHorizontalWheelZoom } from "@/lib/editor/wheel-zoom-coalescer";
import {
  domElementToEditorKeyboardNode,
  shouldHandleNoteDeleteKey,
} from "@/lib/editor/editor-history-shortcut";
import {
  applyNoteDragEdit,
  clipBoundsFromClip,
  deleteSelectedNotes,
  hasExceededDragThreshold,
  hitTestNoteEdge,
  isNoOpNoteEdit,
  pointerDeltaToEditDeltas,
  type NoteDragMode,
} from "@/lib/editor/piano-roll-note-edit";
import {
  applyShiftWheelHorizontalScroll,
  beatToPx,
} from "@/lib/editor/zoom";
import { cn } from "@/lib/utils";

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
  windowHandlers: {
    move: (event: PointerEvent) => void;
    up: (event: PointerEvent) => void;
    cancel: (event: PointerEvent) => void;
  };
}

const PIANO_GESTURE_HELP =
  "Shift+wheel scrolls horizontally · Cmd/Ctrl+wheel zooms time · Option/Alt+wheel zooms pitch height";

function PianoRollPlayhead({
  clipStartBeat,
  clipDurationBeats,
  pixelsPerBeat,
}: {
  clipStartBeat: number;
  clipDurationBeats: number;
  pixelsPerBeat: number;
}) {
  const currentBeat = usePlaybackBeat();
  const localPlayheadBeat = projectBeatToClipBeat(
    currentBeat,
    clipStartBeat,
    clipDurationBeats,
  );

  if (localPlayheadBeat === null) return null;

  return (
    <div
      className="editor-playhead editor-playhead-piano"
      style={{ left: beatToPx(localPlayheadBeat, pixelsPerBeat) }}
      aria-hidden
    />
  );
}

interface PianoRollProps {
  panelHeight: number;
  onPanelHeightChange: (height: number) => void;
  panelHeightBounds: {
    min: number;
    max: number;
    default: number;
  };
}

export function PianoRoll({
  panelHeight,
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
  const gridScrollRef = useRef<HTMLDivElement>(null);
  const keyboardScrollRef = useRef<HTMLDivElement>(null);
  const centeredClipIdRef = useRef<string | null | undefined>(undefined);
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
  const suppressGridClickRef = useRef(false);
  const [previewNotes, setPreviewNotes] = useState<readonly MidiNote[] | null>(
    null,
  );
  const [draggingNoteId, setDraggingNoteId] = useState<string | null>(null);

  pixelsPerBeatRef.current = pixelsPerBeat;
  setPixelsPerBeatRef.current = setPixelsPerBeat;

  if (!horizontalWheelZoomRef.current) {
    horizontalWheelZoomRef.current = createCoalescedHorizontalWheelZoom({
      getPixelsPerBeat: () => pixelsPerBeatRef.current,
      setPixelsPerBeat: (value) => setPixelsPerBeatRef.current(value),
      applyWheelDelta: pianoWheelZoomPixelsPerBeat,
      pendingZoomScroll,
    });
  }

  const selectedClip = useMemo(() => {
    const clipId = project.selection.clipIds[0];
    const trackId = project.selection.trackIds[0];
    if (!clipId || !trackId) return null;
    return findMidiClip(project, trackId, clipId) ?? null;
  }, [project]);

  const isPreviewClip = useMemo(() => {
    const clipId = project.selection.clipIds[0];
    const trackId = project.selection.trackIds[0];
    if (!clipId || !trackId) return false;
    return isPreviewOnlyClip(store, trackId, clipId);
  }, [project.selection.clipIds, project.selection.trackIds, store]);

  const gridWidth = selectedClip
    ? beatToPx(selectedClip.durationBeats, pixelsPerBeat)
    : 400;
  const contentWidth = Math.max(gridWidth, 300);
  const rollHeight = pianoRollHeight(rowHeight);
  const noteHeight = rowHeight - 2;
  const isDisabled = !selectedClip;
  const trackId = project.selection.trackIds[0] ?? null;
  const selectedNoteIds = project.selection.noteIds;
  const selectedClipNoteIds = useMemo(() => {
    if (!selectedClip) return [];
    const clipNoteIds = new Set(selectedClip.notes.map((note) => note.id));
    return selectedNoteIds.filter((noteId) => clipNoteIds.has(noteId));
  }, [selectedClip, selectedNoteIds]);
  const editableSelectedCount =
    selectedClip && !isPreviewClip ? selectedClipNoteIds.length : 0;
  const displayNotes = previewNotes ?? selectedClip?.notes ?? [];

  const pitches = useMemo(
    () => Array.from({ length: PIANO_PITCH_COUNT }, (_, i) => rowIndexToPitch(i)),
    [],
  );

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

  useEffect(() => {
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
      if (!drag) return;
      window.removeEventListener("pointermove", drag.windowHandlers.move);
      window.removeEventListener("pointerup", drag.windowHandlers.up);
      window.removeEventListener("pointercancel", drag.windowHandlers.cancel);
      noteDragRef.current = null;
    };
  }, []);

  const commitClipNotes = useCallback(
    (notes: readonly MidiNote[]) => {
      if (!selectedClip || !trackId || isPreviewClip) return;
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
    [dispatch, isPreviewClip, selectedClip, trackId],
  );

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

  const handleDeleteSelectedNotes = useCallback(() => {
    if (
      !selectedClip ||
      !trackId ||
      isPreviewClip ||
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
    isPreviewClip,
    project.selection,
    selectedClip,
    selectedClipNoteIds,
    trackId,
  ]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!selectedClip || isPreviewClip || selectedClipNoteIds.length === 0) return;
      if (
        !shouldHandleNoteDeleteKey({
          key: event.key,
          metaKey: event.metaKey,
          ctrlKey: event.ctrlKey,
          altKey: event.altKey,
          repeat: event.repeat,
          target: domElementToEditorKeyboardNode(
            event.target instanceof Element ? event.target : null,
          ),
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
    handleDeleteSelectedNotes,
    isPreviewClip,
    selectedClip,
    selectedClipNoteIds.length,
  ]);

  const finishNoteDrag = useCallback(
    (pointerId: number, commit: boolean) => {
      const drag = noteDragRef.current;
      if (!drag || drag.pointerId !== pointerId) return;

      const handlers = drag.windowHandlers;
      window.removeEventListener("pointermove", handlers.move);
      window.removeEventListener("pointerup", handlers.up);
      window.removeEventListener("pointercancel", handlers.cancel);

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
        }
      } else if (!drag.didDrag) {
        handleNoteSelection(drag.noteId, drag.additive);
      }

      noteDragRef.current = null;
      setPreviewNotes(null);
      setDraggingNoteId(null);
    },
    [commitClipNotes, handleNoteSelection],
  );

  const handleNotePointerDown = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>, noteId: string) => {
      if (!selectedClip || isPreviewClip || event.button !== 0) return;
      event.stopPropagation();
      event.preventDefault();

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

          const { rawBeatDelta, rawPitchDelta } = pointerDeltaToEditDeltas({
            deltaXPx,
            deltaYPx,
            pixelsPerBeat,
            rowHeight,
          });
          const nextNotes = applyNoteDragEdit({
            notes: activeDrag.startNotes,
            mode: activeDrag.mode,
            grabbedNoteId: activeDrag.noteId,
            selectedIds: activeDrag.selectedIds,
            rawBeatDelta,
            rawPitchDelta,
            bounds: clipBoundsFromClip(selectedClip),
          });
          activeDrag.previewNotes = nextNotes;
          setPreviewNotes(nextNotes);
        },
        up: (pointerEvent: PointerEvent) => {
          finishNoteDrag(pointerEvent.pointerId, true);
        },
        cancel: (pointerEvent: PointerEvent) => {
          finishNoteDrag(pointerEvent.pointerId, false);
        },
      };

      noteDragRef.current = dragState;
      setDraggingNoteId(noteId);
      event.currentTarget.setPointerCapture(event.pointerId);
      window.addEventListener("pointermove", dragState.windowHandlers.move);
      window.addEventListener("pointerup", dragState.windowHandlers.up);
      window.addEventListener("pointercancel", dragState.windowHandlers.cancel);
    },
    [
      dispatch,
      finishNoteDrag,
      isPreviewClip,
      pixelsPerBeat,
      project.selection,
      rowHeight,
      selectedClip,
      selectedNoteIds,
    ],
  );

  const handleGridClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!selectedClip || isPreviewClip) return;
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
      const snappedBeat = Math.min(
        selectedClip.startBeat +
          selectedClip.durationBeats -
          PIANO_SNAP_BEATS,
        Math.max(
          selectedClip.startBeat,
          Math.round(beat / PIANO_SNAP_BEATS) * PIANO_SNAP_BEATS,
        ),
      );

      const newNote: MidiNote = {
        id: createNoteId(),
        pitch,
        startBeat: snappedBeat,
        durationBeats: 0.5,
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
      project.selection,
      selectedClip,
      isPreviewClip,
      pixelsPerBeat,
      rowHeight,
      trackId,
    ],
  );

  return (
    <div
      className={cn("editor-piano-roll", isDisabled && "is-disabled")}
      role="region"
      aria-label="Piano roll"
    >
      <PanelResizeSeparator
        orientation="horizontal"
        value={panelHeight}
        min={panelHeightBounds.min}
        max={panelHeightBounds.max}
        defaultValue={panelHeightBounds.default}
        onChange={onPanelHeightChange}
        className="editor-resize-handle-piano"
        label="Resize piano roll. Drag up to expand, down to shrink. Double-click to reset."
      />

      <div className="editor-piano-roll-header">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-xs font-medium">
            {selectedClip ? selectedClip.name : "Piano roll"}
          </span>
          {selectedClip && (
            <span className="shrink-0 text-[10px] text-muted-foreground">
              {selectedClip.notes.length} notes
              {isPreviewClip ? " · preview (read-only)" : ""}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {editableSelectedCount > 0 && (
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
          )}
          <ZoomGroup
            label="Time"
            icon={<ArrowLeftRight size={12} />}
            percent={horizontalZoomPercent}
            onZoomIn={() => zoomHorizontal("in")}
            onZoomOut={() => zoomHorizontal("out")}
            onReset={resetHorizontalZoom}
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
          <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
            {pitchRangeLabel()} · 1/4 beat
          </span>
        </div>
      </div>

      {isPreviewClip && (
        <p className="px-2 pb-1 text-[10px] text-(--yellow)">
          Apply or reject the preview to edit notes in this clip.
        </p>
      )}

      <div className="editor-piano-roll-body">
        <div
          ref={keyboardScrollRef}
          className="editor-piano-keyboard-scroll"
          style={{ width: PIANO_KEYBOARD_WIDTH }}
          aria-hidden
        >
          <div className="editor-piano-keyboard" style={{ height: rollHeight }}>
            {pitches.map((pitch) => {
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
                  style={{ height: rowHeight }}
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
            isPreviewClip && "is-read-only",
          )}
          onScroll={handleGridScroll}
          title={`Scroll: trackpad or wheel · ${PIANO_GESTURE_HELP}`}
        >
          <div
            className="editor-piano-roll-grid"
            style={{
              width: contentWidth,
              height: rollHeight,
            }}
            onClick={isDisabled || isPreviewClip ? undefined : handleGridClick}
          >
            {pitches.map((pitch) => (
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
            {selectedClip &&
              Array.from({ length: Math.ceil(selectedClip.durationBeats) }, (_, i) => (
                <div
                  key={i}
                  className="editor-piano-roll-beat-line"
                  style={{ left: beatToPx(i, pixelsPerBeat) }}
                />
              ))}
            {selectedClip && (
              <PianoRollPlayhead
                clipStartBeat={selectedClip.startBeat}
                clipDurationBeats={selectedClip.durationBeats}
                pixelsPerBeat={pixelsPerBeat}
              />
            )}
            {selectedClip &&
              displayNotes.map((note) => {
                const relBeat = note.startBeat - selectedClip.startBeat;
                const isSelected = selectedNoteIds.includes(note.id);
                const noteWidth = Math.max(
                  beatToPx(note.durationBeats, pixelsPerBeat),
                  6,
                );
                const noteLabel = midiPitchLabel(note.pitch);
                const showNoteLabel = noteWidth >= 20 && noteHeight >= 10;
                const isDragging = draggingNoteId === note.id;
                return (
                  <button
                    key={note.id}
                    type="button"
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
                    }}
                    onPointerDown={
                      isPreviewClip
                        ? undefined
                        : (event) => handleNotePointerDown(event, note.id)
                    }
                    onPointerMove={
                      isPreviewClip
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
                      isPreviewClip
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
                    tabIndex={isDisabled || isPreviewClip ? -1 : 0}
                  >
                    {isSelected && !isPreviewClip && (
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
