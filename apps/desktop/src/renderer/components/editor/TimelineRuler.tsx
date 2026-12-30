"use client";

import { barBeats } from "@composer/song/time-signature";
import { useCallback, useMemo, useRef, useState } from "react";
import { createMenuController, Menu, MenuContent } from "@composer/ui/components/menu";
import {
  barToPx,
  beatToPx,
  formatSeekAriaValue,
  previewScaledCssPx,
  rulerBarLines,
  stepSeekBeat,
} from "@/lib/editor/zoom";
import { barRangeLength } from "@/lib/editor/viewport-window";
import { useVisibleRulerBars } from "@/hooks/useVisibleRulerBars";
import { useArrangementSession } from "@/hooks/useArrangementSession";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { useProjectContent } from "@/hooks/useProjectStore";
import { usePlayback } from "@/hooks/usePlayback";
import { useImperativePlayhead } from "@/hooks/useImperativePlayhead";
import { useTimelineRulerDrag } from "@/hooks/useTimelineRulerDrag";
import { audioEngine } from "@/lib/audio/audio-engine";
import { barsToBeats, type Bar, type TimeSignature } from "@composer/song";
import { barFromBeat } from "@composer/song/section-edit";
import { barFromLaneClientX } from "@/lib/editor/section-pointer";
import { DeleteBarsItem, InsertBarsMenu } from "./BarMenuItems";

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
  const [barMenu] = useState(() => createMenuController<{ bar: Bar }>());
  const openBarMenu = (event: React.MouseEvent<HTMLElement>) => {
    event.preventDefault();
    // The keyboard opens it without a position.
    const isKeyboard = event.clientX === 0 && event.clientY === 0;
    const rulerLeft = rulerRef.current?.getBoundingClientRect().left ?? 0;
    const bar = isKeyboard
      ? barFromBeat(audioEngine.getCurrentBeat(), beatsPerBar, project.lengthBars)
      : barFromLaneClientX(event.clientX, rulerLeft, beatsPerBar, pixelsPerBeat, project.lengthBars);
    void barMenu.open({
      payload: { bar },
      anchor: isKeyboard ? event.currentTarget : { x: event.clientX, y: event.clientY },
      focus: "first",
    });
  };
  const { barRange, labelStep } = useVisibleRulerBars(
    rulerRef,
    beatsPerBar,
    project.lengthBars,
  );
  const labeledBars = useMemo(
    () =>
      Array.from(
        { length: barRangeLength(barRange) },
        (_, index) => barRange.startBar + index,
      ).filter((bar) => bar % labelStep === 0),
    [barRange, labelStep],
  );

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
            audioEngine.getCurrentBeat(),
            -1,
            timeSignature,
            maxBeat,
            e.shiftKey ? "bar" : "beat",
          );
          break;
        case "ArrowRight":
          nextBeat = stepSeekBeat(
            audioEngine.getCurrentBeat(),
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
      style={{
        "--ruler-width": previewScaledCssPx(totalWidth),
        "--ruler-bar-lines": rulerBarLines(barToPx(1, beatsPerBar, pixelsPerBeat)),
      }}
      onContextMenu={openBarMenu}
    >
      <div
        ref={rulerRef}
        className={`editor-ruler-interactive${isScrubbing ? " is-scrubbing" : ""}`}
        // eslint-disable-next-line no-restricted-syntax -- dragged on the ruler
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
        {labeledBars.map((bar) => (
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
            <span>{bar + 1}</span>
          </div>
        ))}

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
            // eslint-disable-next-line no-restricted-syntax -- dragged on the ruler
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
            aria-label="Cycle playback. Drag to move range"
            aria-pressed={cycleEnabled}
            title={`${cycleEnabled ? "Disable" : "Enable"} cycle playback · Drag to move`}
            onPointerDown={(event) => beginCycleDrag(event, "move")}
            onClick={handleCycleBodyClick}
            onKeyDown={(event) => handleCycleHandleKeyDown(event, "move")}
          />
          <span
            className="editor-cycle-handle is-end"
            // eslint-disable-next-line no-restricted-syntax -- dragged on the ruler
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

      <Menu controller={barMenu}>
        <MenuContent<{ bar: Bar }>
          side="bottom"
          align="start"
          sideOffset={2}
          collisionPadding={8}
          aria-label="Bar actions"
          finalFocus={() => rulerRef.current}
          onContextMenu={(event) => event.preventDefault()}
        >
          {({ payload }) =>
            payload ? (
              <>
                <InsertBarsMenu atBar={payload.bar} />
                <DeleteBarsItem bar={payload.bar} />
              </>
            ) : null
          }
        </MenuContent>
      </Menu>
    </div>
  );
}
