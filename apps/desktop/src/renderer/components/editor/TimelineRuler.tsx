"use client";

import { barBeats } from "@composer/desktop/shared/time-signature";
import { useCallback, useMemo, useRef } from "react";
import {
  barToPx,
  beatToPx,
  formatSeekAriaValue,
  previewScaledCssPx,
  rulerLabelStep,
  stepSeekBeat,
} from "@/lib/editor/zoom";
import {
  barRangeLength,
  visibleBarRange,
} from "@/lib/editor/viewport-window";
import { useHorizontalScrollViewport } from "@/hooks/useHorizontalScrollViewport";
import { useArrangementSession } from "@/hooks/useArrangementSession";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { useProjectContent } from "@/hooks/useProjectStore";
import { usePlayback } from "@/hooks/usePlayback";
import { useImperativePlayhead } from "@/hooks/useImperativePlayhead";
import { useTimelineRulerDrag } from "@/hooks/useTimelineRulerDrag";
import { playbackEngine } from "@/lib/audio/playback-engine";
import { barsToBeats, type TimeSignature } from "@/lib/project";

function TimelineRulerPlayhead({
  rulerRef,
  pixelsPerBeat,
  timeSignature,
}: {
  rulerRef: React.RefObject<HTMLDivElement | null>;
  pixelsPerBeat: number;
  timeSignature: TimeSignature;
}) {
  const playheadRef = useRef<HTMLDivElement>(null);
  const onBeat = useCallback(
    (projectBeat: number) => {
      const el = rulerRef.current;
      if (!el) return;
      el.setAttribute("aria-valuenow", String(projectBeat));
      el.setAttribute("aria-valuetext", formatSeekAriaValue(projectBeat, timeSignature));
    },
    [rulerRef, timeSignature],
  );
  useImperativePlayhead(playheadRef, { pixelsPerBeat, onBeat });

  return (
    <div ref={playheadRef} className="editor-playhead editor-playhead-ruler" aria-hidden>
      <div className="editor-playhead-handle" />
    </div>
  );
}

export function TimelineRuler() {
  const { project } = useProjectContent();
  const { pixelsPerBeat } = useArrangementZoom();
  const { seek } = usePlayback();
  const {
    snapMode,
    cycleEnabled,
    cycleRange,
    setCycleRange,
    setCycleEnabled,
    toggleCycle,
  } = useArrangementSession();
  const { timeSignature } = project;
  const beatsPerBar = barBeats(timeSignature);
  const maxBeat = barsToBeats(project.lengthBars, timeSignature);
  const totalWidth = barToPx(project.lengthBars, beatsPerBar, pixelsPerBeat);

  const rulerRef = useRef<HTMLDivElement>(null);
  const { scrollLeft, viewportWidth } = useHorizontalScrollViewport({
    contentRef: rulerRef,
  });
  const visibleBars = useMemo(() => {
    const { startBar, endBar } = visibleBarRange(
      scrollLeft,
      viewportWidth,
      pixelsPerBeat,
      beatsPerBar,
      project.lengthBars,
    );
    const count = barRangeLength({ startBar, endBar });
    return Array.from({ length: count }, (_, index) => startBar + index);
  }, [
    beatsPerBar,
    pixelsPerBeat,
    project.lengthBars,
    scrollLeft,
    viewportWidth,
  ]);
  const labelStep = useMemo(() => {
    const pixelsPerBar = beatsPerBar * pixelsPerBeat;
    return rulerLabelStep(pixelsPerBar);
  }, [beatsPerBar, pixelsPerBeat]);

  const rangeContext = useMemo(
    () => ({
      beatsPerBar,
      projectEndBeat: maxBeat,
      snapMode,
    }),
    [beatsPerBar, maxBeat, snapMode],
  );

  const {
    isScrubbing,
    cycleDrag,
    displayRange,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    handleClick,
    beginCycleDrag,
    handleCycleHandleKeyDown,
    handleCycleBodyClick,
  } = useTimelineRulerDrag({
    rulerRef,
    pixelsPerBeat,
    maxBeat,
    beatsPerBar,
    rangeContext,
    cycleRange,
    setCycleRange,
    setCycleEnabled,
    toggleCycle,
    seek,
    snapMode,
  });

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      let nextBeat: number;

      switch (e.key) {
        case "Home":
          nextBeat = 0;
          break;
        case "End":
          nextBeat = maxBeat;
          break;
        case "ArrowLeft":
          nextBeat = stepSeekBeat(
            playbackEngine.getCurrentBeat(),
            -1,
            timeSignature,
            maxBeat,
            e.shiftKey ? "bar" : "beat",
          );
          break;
        case "ArrowRight":
          nextBeat = stepSeekBeat(
            playbackEngine.getCurrentBeat(),
            1,
            timeSignature,
            maxBeat,
            e.shiftKey ? "bar" : "beat",
          );
          break;
        default:
          return;
      }

      e.preventDefault();
      seek(nextBeat);
    },
    [maxBeat, seek, timeSignature],
  );

  return (
    <div
      className="editor-ruler"
      style={{ "--ruler-width": previewScaledCssPx(totalWidth) }}
    >
      <div
        ref={rulerRef}
        className={`editor-ruler-interactive${isScrubbing ? " is-scrubbing" : ""}`}
        role="slider"
        tabIndex={0}
        aria-label="Timeline playhead position"
        aria-valuemin={0}
        aria-valuemax={maxBeat}
        aria-valuenow={0}
        aria-valuetext={formatSeekAriaValue(0, timeSignature)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
      >
        {visibleBars.map((bar) => {
          const shouldShowLabel = bar === 0 || bar % labelStep === 0;
          return (
            <div
              key={bar}
              className="editor-ruler-tick"
              style={{
                "--ruler-tick-left": previewScaledCssPx(
                  barToPx(bar, beatsPerBar, pixelsPerBeat),
                ),
              }}
              aria-hidden
            >
              {shouldShowLabel && <span>{bar + 1}</span>}
            </div>
          );
        })}

        <TimelineRulerPlayhead
          rulerRef={rulerRef}
          pixelsPerBeat={pixelsPerBeat}
          timeSignature={timeSignature}
        />
      </div>

      {displayRange && (
        <div
          className={`editor-cycle-band${cycleEnabled ? " is-enabled" : ""}${
            cycleDrag ? " is-dragging" : ""
          }`}
          style={{
            "--cycle-left": previewScaledCssPx(
              beatToPx(displayRange.startBeat, pixelsPerBeat),
            ),
            "--cycle-width": previewScaledCssPx(
              Math.max(
                beatToPx(
                  displayRange.endBeat - displayRange.startBeat,
                  pixelsPerBeat,
                ),
                2,
              ),
            ),
          }}
          role="group"
          aria-label={`Cycle range ${cycleEnabled ? "enabled" : "disabled"}`}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        >
          <span
            className="editor-cycle-handle is-start"
            role="slider"
            tabIndex={0}
            aria-label="Cycle start"
            aria-valuemin={0}
            aria-valuemax={displayRange.endBeat}
            aria-valuenow={displayRange.startBeat}
            aria-valuetext={formatSeekAriaValue(displayRange.startBeat, timeSignature)}
            onPointerDown={(event) => beginCycleDrag(event, "start")}
            onKeyDown={(event) => handleCycleHandleKeyDown(event, "start")}
          />
          {/* eslint-disable-next-line no-restricted-syntax -- dragged on the ruler */}
          <button
            type="button"
            className="editor-cycle-body"
            aria-label={
              cycleEnabled
                ? "Disable cycle playback or drag to move range"
                : "Enable cycle playback or drag to move range"
            }
            aria-pressed={cycleEnabled}
            title={`${cycleEnabled ? "Disable" : "Enable"} cycle playback · Drag to move`}
            onPointerDown={(event) => beginCycleDrag(event, "move")}
            onClick={handleCycleBodyClick}
            onKeyDown={(event) => handleCycleHandleKeyDown(event, "move")}
          />
          <span
            className="editor-cycle-handle is-end"
            role="slider"
            tabIndex={0}
            aria-label="Cycle end"
            aria-valuemin={displayRange.startBeat}
            aria-valuemax={maxBeat}
            aria-valuenow={displayRange.endBeat}
            aria-valuetext={formatSeekAriaValue(displayRange.endBeat, timeSignature)}
            onPointerDown={(event) => beginCycleDrag(event, "end")}
            onKeyDown={(event) => handleCycleHandleKeyDown(event, "end")}
          />
        </div>
      )}
    </div>
  );
}
