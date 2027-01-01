"use client";

import { useRef, useState, type ComponentProps, type ReactNode } from "react";
import type { MidiNote } from "@composer/song";
import { useDrumClip } from "@/hooks/useDrumClip";
import { useSampleDrop } from "@/hooks/useSampleDrop";
import { useStepGestures } from "@/hooks/useStepGestures";
import { useStepKeys } from "@/hooks/useStepKeys";
import { useStepsInView } from "@/hooks/useStepsInView";
import { takeLettersBack } from "@/hooks/useSoftwareKeyboard";
import { audioEngine } from "@/lib/audio/audio-engine";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import {
  beatFits,
  beatLengthPatches,
  drumRows,
  editSteps,
  fillRow,
  loudnessPercent,
  NEW_HIT_VELOCITY,
  rowVelocities,
  stepGrid,
  stepsPerBarAndBeat,
  swingOfNotes,
  withSwing,
  type DrumRow,
  type StepEdit,
} from "@/lib/editor/drum-steps";
import { isNoOpNoteEdit } from "@/lib/editor/piano-roll-note-edit";
import { starterBeatNotes, type StarterBeat } from "@/lib/editor/starter-beats";
import { cn } from "@composer/ui/lib/utils";
import { PanelResizeSeparator } from "../PanelResizeSeparator";
import type { PianoRoll } from "../PianoRoll";
import { PlayingStep } from "./PlayingStep";
import { StepRow, type RowFill } from "./StepRow";
import { StepsRuler } from "./StepsRuler";
import { StepSequencerHeader } from "./StepSequencerHeader";
import { MoreSoundsButton, NoDrumClip, StepsNotice } from "./StepSequencerMessages";

const NAMES_WIDTH = 128;
/** A drum rings out by itself, so this only has to outlast the press. */
const AUDITION_MS = 200;
const HINT = "Click to add a hit. Drag across to draw, or up and down for loudness.";

function playHit(trackId: string, pitch: number, velocity: number): void {
  audioEngine.auditionMidiNoteOn(trackId, pitch, velocity);
  window.setTimeout(() => audioEngine.auditionMidiNoteOff(trackId, pitch), AUDITION_MS);
}

/** How loud the hit under the pointer is, or how to use the grid. */
function stepStatus(edit: StepEdit | null, rows: readonly DrumRow[]): string {
  const row = rows.find(({ pitch }) => pitch === edit?.row.pitch);
  const step = edit?.steps[0];
  if (!edit || !row || step === undefined || edit.steps.length > 1 || edit.kind === "erase") {
    return HINT;
  }
  return `${row.name}, step ${step + 1}: ${loudnessPercent(edit.velocity)}% loud`;
}

/** Drums as a grid: a row for each sound, a column for each sixteenth note. */
export function StepSequencer({
  viewTabs,
  onCollapsedChange,
  panelHeight,
  onPanelHeightPreview,
  onPanelHeightChange,
  panelHeightBounds,
  pads,
}: ComponentProps<typeof PianoRoll> & { pads?: ReactNode }) {
  const drumClip = useDrumClip();
  const { project, dispatch, track, kit, clip, shownClip, isEditable, beatsPerBar } = drumClip;
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [showsAllRows, setShowsAllRows] = useState(false);
  /** Used while the beat has no off-beat hits to tell it from. */
  const [chosenSwing, setChosenSwing] = useState(0);
  const [draggedSwing, setDraggedSwing] = useState<number | null>(null);

  const steps = stepsPerBarAndBeat(project.timeSignature);
  const straightGrid = stepGrid(shownClip, 0);
  const swing = swingOfNotes(shownClip.notes, straightGrid) ?? chosenSwing;
  const grid = { ...straightGrid, swing };

  const allRows = track && kit ? drumRows(track, kit, shownClip.notes) : [];
  const rows = allRows.filter(
    (row) => showsAllRows || !row.isExtra || rowVelocities(shownClip.notes, row, grid).size > 0,
  );
  const hasExtraRows = allRows.some((row) => row.isExtra);

  const { stepWidth, stepsInView } = useStepsInView(scrollRef, grid.stepCount, NAMES_WIDTH);

  const commitNotes = (notes: readonly MidiNote[], joinsLastEdit = false) => {
    if (!clip || !isEditable || isNoOpNoteEdit(clip.notes, notes)) return;
    dispatch({
      type: "COMMIT_PATCHES",
      joinsLastEdit,
      patches: [{ type: "setMidiClipNotes", trackId: clip.trackId, clipId: clip.id, notes }],
    });
  };
  const commitEdit = (edit: StepEdit, joinsLastEdit = false) => {
    if (clip) commitNotes(editSteps(clip.notes, edit, grid), joinsLastEdit);
  };
  const play = (pitch: number, velocity = NEW_HIT_VELOCITY) => {
    if (track) playHit(track.id, pitch, velocity);
  };
  /** The song plays a new hit by itself when it gets there. */
  const playUnlessPlaying = (pitch: number, velocity: number) => {
    if (!audioEngine.isPlaying()) play(pitch, velocity);
  };
  const velocityAt = (row: DrumRow, step: number) =>
    rowVelocities(shownClip.notes, row, grid).get(step) ?? 0;

  const { pendingEdit, gridProps } = useStepGestures({
    rows,
    velocityAt,
    stepAtClientX: (clientX) => {
      const left = gridRef.current?.getBoundingClientRect().left ?? 0;
      const step = Math.floor((clientX - left - NAMES_WIDTH) / stepWidth);
      return Math.min(grid.stepCount - 1, Math.max(0, step));
    },
    onCommit: commitEdit,
    onHit: playUnlessPlaying,
  });
  const shownNotes = pendingEdit
    ? editSteps(shownClip.notes, pendingEdit, grid)
    : shownClip.notes;

  const toggleStep = (row: DrumRow, step: number) => {
    const hasHit = velocityAt(row, step) > 0;
    commitEdit({
      row,
      steps: [step],
      kind: hasHit ? "erase" : "draw",
      velocity: NEW_HIT_VELOCITY,
    });
    if (!hasHit) playUnlessPlaying(row.pitch, NEW_HIT_VELOCITY);
  };

  const { focusRow, focusStep, onKeyDown } = useStepKeys({
    gridRef,
    rows,
    stepCount: grid.stepCount,
    velocityAt,
    onCommit: commitEdit,
  });
  const focusRowSteps = stepsInView.includes(focusStep)
    ? stepsInView
    : [...stepsInView, focusStep];

  const { target: dropTarget, dropProps } = useSampleDrop((event) => {
    const head = (event.target as Element).closest<HTMLElement>("[data-sample-pitch]");
    return head && track && !track.locked
      ? { trackId: track.id, pitch: Number(head.dataset.samplePitch) }
      : null;
  });

  const applyStarterBeat = (beat: StarterBeat) => {
    if (!clip || !kit) return;
    const { notes, lengthBeats } = starterBeatNotes(beat, kit, grid.startBeat, steps.bar);
    setChosenSwing(beat.swing);
    dispatch({
      type: "COMMIT_PATCHES",
      patches: beatLengthPatches(project, clip, lengthBeats, notes),
    });
  };

  const setBars = (bars: number) => {
    if (!clip) return;
    dispatch({
      type: "COMMIT_PATCHES",
      patches: beatLengthPatches(project, clip, bars * beatsPerBar),
    });
  };

  const commitSwing = (next: number) => {
    setDraggedSwing(null);
    setChosenSwing(next);
    if (clip) commitNotes(withSwing(clip.notes, grid, next));
  };

  const fills: RowFill[] = [
    { label: "Every beat", interval: steps.beat },
    { label: "Every 2nd step", interval: 2 },
    { label: "Every step", interval: 1 },
  ];

  return (
    <div
      className={cn("editor-piano-roll editor-step-sequencer", !clip && "is-disabled")}
      role="region"
      aria-label="Step sequencer"
      onPointerDownCapture={() => setActiveEditingSurface("piano-roll")}
      // Delete would otherwise remove the clip while a step has focus.
      onFocusCapture={() => setActiveEditingSurface("piano-roll")}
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
        label="Resize step sequencer. Drag up to expand, down to shrink. Double-click to reset."
      />
      <StepSequencerHeader
        viewTabs={viewTabs}
        clipName={clip?.name ?? null}
        status={isEditable ? stepStatus(pendingEdit, rows) : ""}
        isEditable={isEditable}
        bars={grid.lengthBeats / beatsPerBar}
        fitsBars={(bars) => beatFits(track?.clips ?? [], shownClip, bars * beatsPerBar)}
        swing={draggedSwing ?? swing}
        onCollapse={() => onCollapsedChange(true)}
        onStarterBeat={applyStarterBeat}
        onClear={() => commitNotes([])}
        onBarsChange={setBars}
        onSwingChange={setDraggedSwing}
        onSwingCommit={commitSwing}
      />
      <StepsNotice isPreview={drumClip.isPreview} isLocked={drumClip.isLocked} />
      <div className="editor-steps-body">
        <div
          ref={scrollRef}
          className="editor-steps-scroll editor-scrollbar"
          inert={!clip}
          {...dropProps}
        >
          <div
            ref={gridRef}
            className={cn("editor-steps", !isEditable && "is-read-only")}
            style={{
              "--step-names-width": `${NAMES_WIDTH}px`,
              "--step-width": `${stepWidth}px`,
              "--step-count": grid.stepCount,
              "--step-row-count": rows.length,
            }}
            role="group"
            aria-label="Steps"
            onKeyDown={onKeyDown}
            // Focus stays where it was, so Space still plays the song.
            onMouseDown={(event) => {
              if (!(event.target as Element).closest("[data-step], .editor-step-row-name")) return;
              event.preventDefault();
              takeLettersBack();
            }}
            {...(isEditable ? gridProps : {})}
          >
            <StepsRuler steps={stepsInView} stepsPerBar={steps.bar} stepsPerBeat={steps.beat} />
            {rows.map((row) => {
              const isFocusRow = row === focusRow;
              return (
                <StepRow
                  key={row.pitch}
                  row={row}
                  velocities={rowVelocities(shownNotes, row, grid)}
                  steps={isFocusRow ? focusRowSteps : stepsInView}
                  stepsPerBar={steps.bar}
                  stepsPerBeat={steps.beat}
                  focusableStep={isFocusRow ? focusStep : null}
                  fills={fills}
                  isEditable={isEditable}
                  isDropTarget={dropTarget?.pitch === row.pitch}
                  onPlay={() => play(row.pitch)}
                  onFill={(interval) => {
                    if (clip) commitNotes(fillRow(clip.notes, row, interval, grid));
                  }}
                  onToggle={(step) => toggleStep(row, step)}
                />
              );
            })}
            {clip && (
              <PlayingStep
                scrollRef={scrollRef}
                startBeat={grid.startBeat}
                lengthBeats={grid.lengthBeats}
                clipEndBeat={clip.startBeat + clip.durationBeats}
                stepWidth={stepWidth}
                namesWidth={NAMES_WIDTH}
              />
            )}
          </div>
          {hasExtraRows && (
            <MoreSoundsButton
              hiddenCount={allRows.length - rows.length}
              isExpanded={showsAllRows}
              onToggle={() => setShowsAllRows((shown) => !shown)}
            />
          )}
        </div>
        {pads}
        {!clip && <NoDrumClip onNewBeat={drumClip.startNewBeat} />}
      </div>
    </div>
  );
}
