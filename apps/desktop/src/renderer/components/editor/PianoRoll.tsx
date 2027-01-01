"use client";

import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PanelResizeSeparator } from "./PanelResizeSeparator";
import { PianoRollGrid } from "./piano-roll/PianoRollGrid";
import { PianoRollHeader } from "./piano-roll/PianoRollHeader";
import { PianoRollKeyboard } from "./piano-roll/PianoRollKeyboard";
import { PianoRollRuler } from "./piano-roll/PianoRollRuler";
import { PianoRollVelocityLane } from "./piano-roll/PianoRollVelocityLane";
import { useProjectStoreWithSelection } from "@/hooks/useProjectStore";
import { usePianoRollZoom } from "@/hooks/usePianoRollZoom";
import { useArrangementSession } from "@/hooks/useArrangementSession";
import { usePianoRollClipContext } from "@/hooks/usePianoRollClipContext";
import { useChordTools } from "@/hooks/useChordTools";
import { usePianoRollMarquee } from "@/hooks/usePianoRollMarquee";
import { usePianoRollNoteCommands } from "@/hooks/usePianoRollNoteCommands";
import { usePianoRollNoteDrag } from "@/hooks/usePianoRollNoteDrag";
import { usePianoRollVelocityDrag } from "@/hooks/usePianoRollVelocityDrag";
import { usePianoRollScrollZoom } from "@/hooks/usePianoRollScrollZoom";
import { usePianoRollKeyboardAudition } from "@/hooks/usePianoRollKeyboardAudition";
import { isDrumKitId } from "@composer/song/instruments";
import { samplesOnPads, type MidiClip, type MidiNote } from "@composer/song";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import { cn } from "@composer/ui/lib/utils";

interface PianoRollProps {
  /** Switches the bottom panel to the track's devices and back. */
  viewTabs: ReactNode;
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
  viewTabs,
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
  const { snapMode, quantizeFeel, setQuantizeFeel } = useArrangementSession();
  const gridScrollRef = useRef<HTMLDivElement>(null);
  const gridContentRef = useRef<HTMLDivElement>(null);
  const keyboardScrollRef = useRef<HTMLDivElement>(null);
  const rulerRef = useRef<HTMLDivElement>(null);
  const velocityLaneRef = useRef<HTMLDivElement>(null);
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
  const [velocityDelta, setVelocityDelta] = useState<number | null>(null);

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
    selectedVelocity,
    velocityControlValue,
    velocityReadout,
    rulerGridImage,
    noteGridImage,
    rulerTicks,
    velocityLaneNotes,
    visibleNotes,
    snapBeats,
  } = usePianoRollClipContext({
    project,
    store,
    pixelsPerBeat,
    rowHeight,
    gridScrollRef,
    velocityDelta,
    marqueePreviewNoteIds,
    draggingNoteIds,
    snapMode,
  });

  const {
    addNotes,
    selectNotes,
    commitClipNotes,
    commitVelocityDelta,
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
    selectedNoteIds,
    selectedClipNoteIds,
    selectedSourceDuration,
    selectedSourceBounds,
    snapMode,
    snapBeats,
    pixelsPerBeat,
    rowHeight,
    gridScrollRef,
    gridContentRef,
    suppressGridClickRef,
    quantizeFeel,
    setVelocityDelta,
  });

  const chordTools = useChordTools({
    store,
    selectedClip,
    selectedClipNoteIds,
    commitClipNotes,
    selectNotes,
  });

  const {
    auditionEnabled,
    pressedPitch,
    handleKeyPointerDown,
    handleKeyPointerUp,
    handleKeyPointerCancel,
    auditionNoteOn,
    auditionNoteOff,
  } = usePianoRollKeyboardAudition({
    project,
    selectedClipTrackId: trackId,
  });

  const { handleNotePointerDown, notesLeftInPlace, bindNoteElement } = usePianoRollNoteDrag({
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
      addNotes,
      commitClipNotes,
      handleNoteSelection,
      auditionNoteOn,
      auditionNoteOff,
    });

  const handleVelocityLanePointerDown = usePianoRollVelocityDrag({
    selectedClip,
    isNotesEditable,
    notes: velocityLaneNotes,
    selectedNoteIdSet: displaySelectedNoteIdSet,
    pixelsPerBeat,
    setVelocityDelta,
    commitVelocityDelta,
    handleNoteSelection,
  });

  const { handleGridScroll, handleResetTimeZoom, handleZoomHorizontal } =
    usePianoRollScrollZoom({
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
    });

  useLayoutEffect(() => {
    selectedClipRef.current = selectedClip;
    isPreviewClipRef.current = isPreviewClip;
    contentWidthRef.current = contentWidth;
    rollHeightRef.current = rollHeight;
    updateGridPointerRef.current = updateGridPointer;
  }, [selectedClip, isPreviewClip, contentWidth, rollHeight, updateGridPointer]);

  const selectedTrack = project.tracks.find((track) => track.id === trackId);
  const drumKit =
    selectedTrack?.kind === "midi" && isDrumKitId(selectedTrack.instrumentId)
      ? selectedTrack.instrumentId
      : null;

  const sampleNames = useMemo(
    () =>
      new Map(
        selectedTrack?.kind === "midi"
          ? samplesOnPads(selectedTrack).map(({ pitch, name }) => [pitch, name])
          : [],
      ),
    [selectedTrack],
  );

  const draggingNoteIdSet = useMemo(
    () => (draggingNoteIds ? new Set(draggingNoteIds) : null),
    [draggingNoteIds],
  );
  const getIsNoteDragActive = useCallback(() => noteDragRef.current !== null, []);
  const handleNoteClick = useCallback((_note: MidiNote) => {
    suppressGridClickRef.current = false;
  }, []);

  return (
    <div
      className={cn(
        "editor-piano-roll",
        isDisabled && "is-disabled",
      )}
      role="region"
      aria-label="Piano roll"
      onPointerDownCapture={() => {
        setActiveEditingSurface("piano-roll");
      }}
    >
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

      <PianoRollHeader
        viewTabs={viewTabs}
        onCollapsedChange={onCollapsedChange}
        selectedClip={selectedClip}
        isPreviewClip={isPreviewClip}
        isLockedClip={isLockedClip}
        editableSelectedCount={editableSelectedCount}
        velocityControlValue={velocityControlValue}
        velocityReadout={velocityReadout}
        onVelocityChange={(value) => setVelocityDelta(value - selectedVelocity.sliderValue)}
        onVelocityCommit={() => {
          if (velocityDelta !== null) commitVelocityDelta(velocityDelta);
        }}
        snapMode={snapMode}
        quantizeFeel={quantizeFeel}
        onQuantizeFeelChange={setQuantizeFeel}
        onQuantizeSelectedNotes={handleQuantizeSelectedNotes}
        chordTools={chordTools}
        onDeleteSelectedNotes={handleDeleteSelectedNotes}
        horizontalZoomPercent={horizontalZoomPercent}
        verticalZoomPercent={verticalZoomPercent}
        onZoomHorizontal={handleZoomHorizontal}
        onResetTimeZoom={handleResetTimeZoom}
        onZoomVertical={zoomVertical}
        onResetVerticalZoom={resetVerticalZoom}
      />

      {isPreviewClip && (
        <p className="editor-detail-notice is-warning">
          Apply or reject the preview to edit notes in this clip.
        </p>
      )}

      {!isPreviewClip && isLockedClip && (
        <p className="editor-detail-notice">
          This clip is locked. Notes are read-only, but you can still view and select them.
        </p>
      )}

      <div className="editor-piano-roll-body">
        <PianoRollRuler
          rulerRef={rulerRef}
          contentWidth={contentWidth}
          beatGridBackgroundImage={rulerGridImage}
          hasSelectedClip={Boolean(selectedClip)}
          rulerTicks={rulerTicks}
          pixelsPerBeat={pixelsPerBeat}
        />

        <PianoRollKeyboard
          ref={keyboardScrollRef}
          rollHeight={rollHeight}
          rowHeight={rowHeight}
          visiblePitches={visiblePitches}
          projectKey={project.key}
          scale={project.scale}
          drumKit={drumKit}
          sampleNames={sampleNames}
          sampleTrackId={selectedTrack?.kind === "midi" && !selectedTrack.locked ? trackId : null}
          auditionEnabled={auditionEnabled}
          pressedPitch={pressedPitch}
          onKeyPointerDown={handleKeyPointerDown}
          onKeyPointerUp={handleKeyPointerUp}
          onKeyPointerCancel={handleKeyPointerCancel}
        />

        <PianoRollGrid
          gridScrollRef={gridScrollRef}
          gridContentRef={gridContentRef}
          selectedClip={selectedClip}
          selectedSourceDuration={selectedSourceDuration}
          clipPixelWidth={clipPixelWidth}
          contentWidth={contentWidth}
          rollHeight={rollHeight}
          rowHeight={rowHeight}
          noteHeight={noteHeight}
          pixelsPerBeat={pixelsPerBeat}
          visiblePitches={visiblePitches}
          projectKey={project.key}
          scale={project.scale}
          visibleNotes={visibleNotes}
          notesLeftInPlace={notesLeftInPlace}
          beatGridImage={noteGridImage}
          marqueeRect={marqueeRect}
          isDisabled={isDisabled}
          isPreviewClip={isPreviewClip}
          isLockedClip={isLockedClip}
          isNotesEditable={isNotesEditable}
          displaySelectedNoteIdSet={displaySelectedNoteIdSet}
          draggingNoteIdSet={draggingNoteIdSet}
          getIsNoteDragActive={getIsNoteDragActive}
          bindNoteElement={bindNoteElement}
          onGridScroll={handleGridScroll}
          onGridPointerDown={handleGridPointerDown}
          onGridPointerMove={handleGridPointerMove}
          onGridClick={handleGridClick}
          onNotePointerDown={handleNotePointerDown}
          onNoteClick={handleNoteClick}
        />

        {selectedClip && (
          <PianoRollVelocityLane
            laneRef={velocityLaneRef}
            notes={velocityLaneNotes}
            selectedNoteIdSet={displaySelectedNoteIdSet}
            clipStartBeat={selectedClip.startBeat}
            pixelsPerBeat={pixelsPerBeat}
            contentWidth={contentWidth}
            beatGridImage={noteGridImage}
            isNotesEditable={isNotesEditable}
            onPointerDown={isPreviewClip ? undefined : handleVelocityLanePointerDown}
          />
        )}

        {isDisabled && (
          <div className="editor-piano-roll-overlay" aria-hidden>
            <p className="text-xs text-muted-foreground">
              Select a MIDI clip to edit notes, or right-click a MIDI track to create one
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
