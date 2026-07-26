"use client";

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { PanelResizeSeparator } from "./PanelResizeSeparator";
import { PianoRollHeader } from "./piano-roll/PianoRollHeader";
import { PianoRollKeyboard } from "./piano-roll/PianoRollKeyboard";
import { PianoRollNote } from "./piano-roll/PianoRollNote";
import { PianoRollPlayhead } from "./piano-roll/PianoRollPlayhead";
import { PianoRollRuler } from "./piano-roll/PianoRollRuler";
import { PIANO_GESTURE_HELP, snapModeLabel } from "./piano-roll/piano-roll-ui";
import { useProjectStoreWithSelection } from "@/hooks/useProjectStore";
import { usePianoRollZoom } from "@/hooks/usePianoRollZoom";
import { useArrangementSession } from "@/hooks/useArrangementSession";
import { usePianoRollClipContext } from "@/hooks/usePianoRollClipContext";
import { usePianoRollMarquee } from "@/hooks/usePianoRollMarquee";
import { usePianoRollNoteCommands } from "@/hooks/usePianoRollNoteCommands";
import { usePianoRollNoteDrag } from "@/hooks/usePianoRollNoteDrag";
import { usePianoRollScrollZoom } from "@/hooks/usePianoRollScrollZoom";
import { type MidiClip } from "@/lib/project";
import { isBlackKey, isCNote, pitchToY } from "@/lib/editor/piano-roll";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import { cn } from "@/lib/utils";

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
  const { project, store, dispatch } = useProjectStoreWithSelection();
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
  const noteDragRef = useRef<unknown | null>(null);
  const suppressGridClickRef = useRef(false);
  const selectedClipRef = useRef<MidiClip | null>(null);
  const isPreviewClipRef = useRef(false);
  const contentWidthRef = useRef(0);
  const rollHeightRef = useRef(0);
  const updateGridPointerRef = useRef<(clientX: number, clientY: number) => void>(() => {});
  const [draggingNoteIds, setDraggingNoteIds] = useState<readonly string[] | null>(
    null,
  );
  const [velocityDraft, setVelocityDraft] = useState<number | null>(null);

  const snapLabel = snapModeLabel(snapMode);

  const {
    marqueeRect,
    marqueePreviewNoteIds,
    handleGridPointerDown,
  } = usePianoRollMarquee({
    gridContentRef,
    noteDragRef,
    suppressGridClickRef,
    selectedClipRef,
    isPreviewClipRef,
    project,
    dispatch,
    selectedNoteIds: project.selection.noteIds,
    contentWidthRef,
    rollHeightRef,
    pixelsPerBeat,
    rowHeight,
    updateGridPointerRef,
  });

  const {
    selectedClip,
    trackId,
    isPreviewClip,
    isLockedClip,
    isNotesEditable,
    selectedSourceDuration,
    selectedSourceBounds,
    clipPixelWidth,
    scrollLeft,
    viewportWidth,
    contentWidth,
    rollHeight,
    noteHeight,
    visiblePitches,
    isDisabled,
    selectedNoteIds,
    displaySelectedNoteIdSet,
    selectedClipNoteIds,
    editableSelectedCount,
    velocityControlValue,
    velocityReadout,
    canQuantizeSelectedNotes,
    beatGridStyle,
    rulerTicks,
    visibleNotes,
    snapBeats,
  } = usePianoRollClipContext({
    project,
    store,
    pixelsPerBeat,
    rowHeight,
    collapsed,
    gridScrollRef,
    velocityDraft,
    marqueePreviewNoteIds,
    draggingNoteIds,
    snapMode,
  });

  const {
    commitClipNotes,
    commitVelocityDraft,
    handleQuantizeSelectedNotes,
    handleNoteSelection,
    handleDeleteSelectedNotes,
    handleGridPointerMove,
    handleGridClick,
    updateGridPointer,
  } = usePianoRollNoteCommands({
    project,
    dispatch,
    selectedClip,
    trackId,
    isNotesEditable,
    isPreviewClip,
    isLockedClip,
    selectedNoteIds,
    selectedClipNoteIds,
    selectedSourceDuration,
    selectedSourceBounds,
    snapBeats,
    pixelsPerBeat,
    rowHeight,
    gridContentRef,
    suppressGridClickRef,
    velocityDraft,
    setVelocityDraft,
  });

  const { handleNotePointerDown, bindNoteElement } = usePianoRollNoteDrag({
      noteDragRef,
      suppressGridClickRef,
      setDraggingNoteIds,
      selectedClip,
      isPreviewClip,
      isLockedClip,
      selectedNoteIds,
      project,
      dispatch,
      pixelsPerBeat,
      rowHeight,
      selectedSourceBounds,
      snapBeats,
      commitClipNotes,
      handleNoteSelection,
    });

  const { handleGridScroll, handleResetTimeZoom, handleZoomHorizontal } =
    usePianoRollScrollZoom({
      gridScrollRef,
      gridContentRef,
      keyboardScrollRef,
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
    });

  useLayoutEffect(() => {
    selectedClipRef.current = selectedClip;
    isPreviewClipRef.current = isPreviewClip;
    contentWidthRef.current = contentWidth;
    rollHeightRef.current = rollHeight;
    updateGridPointerRef.current = updateGridPointer;
  }, [selectedClip, isPreviewClip, contentWidth, rollHeight, updateGridPointer]);

  const draggingNoteIdSet = useMemo(
    () => (draggingNoteIds ? new Set(draggingNoteIds) : null),
    [draggingNoteIds],
  );
  const getIsNoteDragActive = useCallback(() => noteDragRef.current !== null, []);
  const handleNoteClick = useCallback(() => {
    suppressGridClickRef.current = false;
  }, []);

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

      <PianoRollHeader
        collapsed={collapsed}
        onCollapsedChange={onCollapsedChange}
        selectedClip={selectedClip}
        isPreviewClip={isPreviewClip}
        isLockedClip={isLockedClip}
        editableSelectedCount={editableSelectedCount}
        velocityControlValue={velocityControlValue}
        velocityReadout={velocityReadout}
        onVelocityChange={setVelocityDraft}
        onVelocityCommit={commitVelocityDraft}
        canQuantizeSelectedNotes={canQuantizeSelectedNotes}
        snapLabel={snapLabel}
        snapBeats={snapBeats}
        onQuantizeSelectedNotes={handleQuantizeSelectedNotes}
        onDeleteSelectedNotes={handleDeleteSelectedNotes}
        horizontalZoomPercent={horizontalZoomPercent}
        verticalZoomPercent={verticalZoomPercent}
        onZoomHorizontal={handleZoomHorizontal}
        onResetTimeZoom={handleResetTimeZoom}
        onZoomVertical={zoomVertical}
        onResetVerticalZoom={resetVerticalZoom}
      />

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
        <PianoRollRuler
          contentWidth={contentWidth}
          scrollLeft={scrollLeft}
          beatGridBackgroundImage={beatGridStyle.backgroundImage}
          hasSelectedClip={Boolean(selectedClip)}
          rulerTicks={rulerTicks}
          pixelsPerBeat={pixelsPerBeat}
        />

        <PianoRollKeyboard
          ref={keyboardScrollRef}
          rollHeight={rollHeight}
          rowHeight={rowHeight}
          visiblePitches={visiblePitches}
        />

        <div
          ref={gridScrollRef}
          className={cn(
            "editor-piano-roll-grid-scroll editor-scrollbar",
            !isNotesEditable && "is-read-only",
          )}
          onScroll={handleGridScroll}
          title={`Scroll: trackpad or wheel · ${PIANO_GESTURE_HELP}`}
        >
          {/* react-doctor-disable-next-line react-doctor/click-events-have-key-events, react-doctor/no-static-element-interactions -- canvas-like MIDI note grid uses pointer events for editing */}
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
              visibleNotes.map((note) => (
                <PianoRollNote
                  key={note.id}
                  note={note}
                  clipStartBeat={selectedClip.startBeat}
                  pixelsPerBeat={pixelsPerBeat}
                  rowHeight={rowHeight}
                  noteHeight={noteHeight}
                  isSelected={displaySelectedNoteIdSet.has(note.id)}
                  isDragging={draggingNoteIdSet?.has(note.id) ?? false}
                  isNotesEditable={isNotesEditable}
                  isPreviewClip={isPreviewClip}
                  isLockedClip={isLockedClip}
                  isDisabled={isDisabled}
                  getIsNoteDragActive={getIsNoteDragActive}
                  onNoteElement={bindNoteElement(note.id)}
                  onNotePointerDown={handleNotePointerDown}
                  onNoteClick={handleNoteClick}
                />
              ))}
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
