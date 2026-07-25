"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  barToPx,
  beatToPx,
  formatSeekAriaValue,
  pointerToSeekBeat,
  previewScaledCssPx,
  pxToBeat,
  rulerLabelStep,
  stepSeekBeat,
} from "@/lib/editor/zoom";
import {
  barRangeLength,
  visibleBarRange,
} from "@/lib/editor/viewport-window";
import { useHorizontalScrollViewport } from "@/hooks/useHorizontalScrollViewport";
import { createPointerClientXCoalescer } from "@/lib/editor/pointer-client-x-coalescer";
import {
  CYCLE_LANE_HEIGHT_PX,
  drawCycleRange,
  hasExceededCycleRangeHorizontalDragThreshold,
  moveCycleRange,
  resizeCycleRangeEnd,
  resizeCycleRangeStart,
  snapCycleRange,
  snapBeatsForMode,
  type CycleBeatRange,
  type CycleRangeContext,
} from "@/lib/editor/cycle-range-edit";
import { useArrangementSession } from "@/hooks/useArrangementSession";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { useProjectStore } from "@/hooks/useProjectStore";
import { usePlayback } from "@/hooks/usePlayback";
import { useImperativePlayhead } from "@/hooks/useImperativePlayhead";
import { playbackEngine } from "@/lib/audio/playback-engine";
import { barsToBeats } from "@/lib/project";

type CycleDragMode = "start" | "end" | "move" | "draw";

type CycleDragState = {
  mode: CycleDragMode;
  pointerId: number;
  startClientX: number;
  startRange: CycleBeatRange;
  /** Fixed beat the range grows from when drawing a new cycle range. */
  anchorBeat?: number;
};

function TimelineRulerPlayhead({
  rulerRef,
  pixelsPerBeat,
  beatsPerBar,
}: {
  rulerRef: React.RefObject<HTMLDivElement | null>;
  pixelsPerBeat: number;
  beatsPerBar: number;
}) {
  const playheadRef = useRef<HTMLDivElement>(null);
  const onBeat = useCallback(
    (projectBeat: number) => {
      const el = rulerRef.current;
      if (!el) return;
      el.setAttribute("aria-valuenow", String(projectBeat));
      el.setAttribute("aria-valuetext", formatSeekAriaValue(projectBeat, beatsPerBar));
    },
    [beatsPerBar, rulerRef],
  );
  useImperativePlayhead(playheadRef, { pixelsPerBeat, onBeat });

  return (
    <div ref={playheadRef} className="editor-playhead editor-playhead-ruler" aria-hidden>
      <div className="editor-playhead-handle" />
    </div>
  );
}

export function TimelineRuler() {
  const { project } = useProjectStore();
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
  const { beatsPerBar } = project.timeSignature;
  const maxBeat = barsToBeats(project.lengthBars, project.timeSignature);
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

  const rangeContext = useMemo<CycleRangeContext>(
    () => ({
      beatsPerBar,
      projectEndBeat: maxBeat,
      snapMode,
    }),
    [beatsPerBar, maxBeat, snapMode],
  );

  const didDragRef = useRef(false);
  const lastAppliedPointerXRef = useRef<number | null>(null);
  const cycleDragRef = useRef<CycleDragState | null>(null);
  const cyclePreviewRef = useRef<CycleBeatRange | null>(null);
  const cycleDidMoveRef = useRef(false);
  const applyPointerSeekRef = useRef<(clientX: number) => void>(() => {});
  const applyCycleDragRef = useRef<(clientX: number) => void>(() => {});
  const scrubCoalescerRef = useRef(
    createPointerClientXCoalescer((clientX) => applyPointerSeekRef.current(clientX)),
  );
  const cycleCoalescerRef = useRef(
    createPointerClientXCoalescer((clientX) => applyCycleDragRef.current(clientX)),
  );
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [cycleDrag, setCycleDrag] = useState<CycleDragState | null>(null);
  const [cyclePreview, setCyclePreview] = useState<CycleBeatRange | null>(null);

  useEffect(() => {
    cyclePreviewRef.current = cyclePreview;
  }, [cyclePreview]);

  useEffect(() => {
    cycleDragRef.current = cycleDrag;
  }, [cycleDrag]);

  const beatFromClientX = useCallback(
    (clientX: number) => {
      const el = rulerRef.current;
      if (!el) return 0;
      return pointerToSeekBeat(
        clientX,
        el.getBoundingClientRect().left,
        pixelsPerBeat,
        maxBeat,
      );
    },
    [maxBeat, pixelsPerBeat],
  );

  const applyCycleDrag = useCallback(
    (drag: CycleDragState, clientX: number) => {
      const { mode, startRange, startClientX } = drag;
      let nextRange: CycleBeatRange;

      if (mode === "draw") {
        nextRange = drawCycleRange(
          drag.anchorBeat ?? startRange.startBeat,
          beatFromClientX(clientX),
          rangeContext,
        );
      } else if (mode === "start") {
        nextRange = resizeCycleRangeStart(startRange, beatFromClientX(clientX), rangeContext);
      } else if (mode === "end") {
        nextRange = resizeCycleRangeEnd(startRange, beatFromClientX(clientX), rangeContext);
      } else {
        const deltaBeat = pxToBeat(clientX - startClientX, pixelsPerBeat);
        nextRange = moveCycleRange(startRange, deltaBeat, rangeContext);
      }

      setCyclePreview(nextRange);
      cyclePreviewRef.current = nextRange;
    },
    [beatFromClientX, rangeContext],
  );

  const queueCycleDrag = useCallback((clientX: number) => {
    cycleCoalescerRef.current.queue(clientX);
  }, []);

  const flushCycleDrag = useCallback((clientX: number) => {
    cycleCoalescerRef.current.flush(clientX);
  }, []);

  useEffect(() => {
    if (!cycleDrag) return;

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerId !== cycleDrag.pointerId) return;
      event.preventDefault();
      const exceededDragThreshold =
        hasExceededCycleRangeHorizontalDragThreshold(
          cycleDrag.startClientX,
          event.clientX,
        );
      if (exceededDragThreshold) {
        cycleDidMoveRef.current = true;
      } else if (cycleDrag.mode === "move" || cycleDrag.mode === "draw") {
        return;
      }
      queueCycleDrag(event.clientX);
    };

    const commitDrag = (event: PointerEvent) => {
      if (event.pointerId !== cycleDrag.pointerId) return;
      // move/draw ignore sub-threshold motion during pointermove — do not flush a
      // click-sized offset into the preview on pointerup.
      const shouldFlushPreview =
        cycleDidMoveRef.current ||
        (cycleDrag.mode !== "move" && cycleDrag.mode !== "draw");
      if (shouldFlushPreview) {
        flushCycleDrag(event.clientX);
      } else {
        cycleCoalescerRef.current.cancel();
      }
      const preview = cyclePreviewRef.current;
      setCycleDrag(null);
      setCyclePreview(null);
      cyclePreviewRef.current = null;

      if (cycleDrag.mode === "draw") {
        // A plain click in the lane (no drag) leaves the cycle untouched.
        if (!cycleDidMoveRef.current || !preview) return;
        setCycleRange(snapCycleRange(preview, rangeContext));
        setCycleEnabled(true);
        return;
      }

      if (!preview) return;
      const snapped = snapCycleRange(preview, rangeContext);
      if (
        snapped.startBeat === cycleDrag.startRange.startBeat &&
        snapped.endBeat === cycleDrag.startRange.endBeat
      ) {
        return;
      }
      setCycleRange(snapped);
    };

    const cancelDrag = (event: PointerEvent) => {
      if (event.pointerId !== cycleDrag.pointerId) return;
      cycleCoalescerRef.current.cancel();
      cycleDidMoveRef.current = false;
      setCycleDrag(null);
      setCyclePreview(null);
      cyclePreviewRef.current = null;
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: false });
    window.addEventListener("pointerup", commitDrag);
    window.addEventListener("pointercancel", cancelDrag);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", commitDrag);
      window.removeEventListener("pointercancel", cancelDrag);
    };
  }, [cycleDrag, flushCycleDrag, queueCycleDrag, rangeContext, setCycleEnabled, setCycleRange]);

  const beginCycleDrag = useCallback(
    (event: React.PointerEvent<HTMLElement>, mode: CycleDragMode) => {
      if (event.button !== 0 || !cycleRange) return;
      event.preventDefault();
      event.stopPropagation();
      cycleDidMoveRef.current = false;
      event.currentTarget.setPointerCapture(event.pointerId);
      setCycleDrag({
        mode,
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startRange: cyclePreview ?? cycleRange,
      });
      const initialPreview = cyclePreview ?? cycleRange;
      setCyclePreview(initialPreview);
      cyclePreviewRef.current = initialPreview;
    },
    [cyclePreview, cycleRange],
  );

  const isCycleTarget = useCallback((target: EventTarget | null) => {
    return target instanceof Element && Boolean(target.closest(".editor-cycle-band"));
  }, []);

  const seekFromPointer = useCallback(
    (clientX: number) => {
      const el = rulerRef.current;
      if (!el) return;
      const beat = pointerToSeekBeat(
        clientX,
        el.getBoundingClientRect().left,
        pixelsPerBeat,
        maxBeat,
      );
      seek(beat);
    },
    [pixelsPerBeat, maxBeat, seek],
  );

  const applyPointerSeek = useCallback(
    (clientX: number) => {
      if (lastAppliedPointerXRef.current === clientX) return;
      lastAppliedPointerXRef.current = clientX;
      seekFromPointer(clientX);
    },
    [seekFromPointer],
  );

  applyPointerSeekRef.current = applyPointerSeek;

  applyCycleDragRef.current = (clientX: number) => {
    const drag = cycleDragRef.current;
    if (drag) applyCycleDrag(drag, clientX);
  };

  const queuePointerSeek = useCallback((clientX: number) => {
    scrubCoalescerRef.current.queue(clientX);
  }, []);

  const flushPointerSeek = useCallback((clientX: number) => {
    scrubCoalescerRef.current.flush(clientX);
  }, []);

  useEffect(
    () => () => {
      scrubCoalescerRef.current.dispose();
      cycleCoalescerRef.current.dispose();
    },
    [],
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || isCycleTarget(e.target)) return;

      // Pointer down in the top cycle lane draws a new cycle range instead of
      // seeking. Window listeners drive the drag; skip pointer capture so the
      // ruler's own scrub handlers stay inert.
      const rulerTop = e.currentTarget.getBoundingClientRect().top;
      if (e.clientY - rulerTop <= CYCLE_LANE_HEIGHT_PX) {
        e.preventDefault();
        const anchorBeat = beatFromClientX(e.clientX);
        cycleDidMoveRef.current = false;
        setCycleDrag({
          mode: "draw",
          pointerId: e.pointerId,
          startClientX: e.clientX,
          startRange: { startBeat: anchorBeat, endBeat: anchorBeat },
          anchorBeat,
        });
        return;
      }

      didDragRef.current = false;
      lastAppliedPointerXRef.current = null;
      setIsScrubbing(true);
      e.currentTarget.setPointerCapture(e.pointerId);
      applyPointerSeek(e.clientX);
    },
    [applyPointerSeek, beatFromClientX, isCycleTarget],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      didDragRef.current = true;
      queuePointerSeek(e.clientX);
    },
    [queuePointerSeek],
  );

  const handlePointerCancel = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      scrubCoalescerRef.current.cancel();
      lastAppliedPointerXRef.current = null;
      e.currentTarget.releasePointerCapture(e.pointerId);
      setIsScrubbing(false);
    },
    [],
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      flushPointerSeek(e.clientX);
      e.currentTarget.releasePointerCapture(e.pointerId);
      setIsScrubbing(false);
    },
    [flushPointerSeek],
  );

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (didDragRef.current || isCycleTarget(e.target)) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    [isCycleTarget],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      let nextBeat: number | null = null;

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
            beatsPerBar,
            maxBeat,
            e.shiftKey ? "bar" : "beat",
          );
          break;
        case "ArrowRight":
          nextBeat = stepSeekBeat(
            playbackEngine.getCurrentBeat(),
            1,
            beatsPerBar,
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
    [beatsPerBar, maxBeat, seek],
  );

  const snapStep = snapBeatsForMode(snapMode, beatsPerBar) ?? 1;

  const nudgeCycleRange = useCallback(
    (mode: CycleDragMode, direction: -1 | 1) => {
      if (!cycleRange) return;
      const base = cyclePreview ?? cycleRange;

      if (mode === "move") {
        setCycleRange(moveCycleRange(base, direction * snapStep, rangeContext));
        return;
      }

      if (mode === "start") {
        setCycleRange(
          resizeCycleRangeStart(base, base.startBeat + direction * snapStep, rangeContext),
        );
        return;
      }

      setCycleRange(
        resizeCycleRangeEnd(base, base.endBeat + direction * snapStep, rangeContext),
      );
    },
    [cyclePreview, cycleRange, rangeContext, setCycleRange, snapStep],
  );

  const handleCycleHandleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLElement>, mode: CycleDragMode) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      event.stopPropagation();
      nudgeCycleRange(mode, event.key === "ArrowLeft" ? -1 : 1);
    },
    [nudgeCycleRange],
  );

  const displayRange = cyclePreview ?? cycleRange;

  return (
    <div
      ref={rulerRef}
      className={`editor-ruler editor-ruler-interactive${isScrubbing ? " is-scrubbing" : ""}`}
      style={{ width: previewScaledCssPx(totalWidth) }}
      role="slider"
      tabIndex={0}
      aria-label="Timeline playhead position"
      aria-valuemin={0}
      aria-valuemax={maxBeat}
      aria-valuenow={0}
      aria-valuetext={formatSeekAriaValue(0, beatsPerBar)}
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
              left: previewScaledCssPx(barToPx(bar, beatsPerBar, pixelsPerBeat)),
            }}
            aria-hidden
          >
            {shouldShowLabel && <span>{bar + 1}</span>}
          </div>
        );
      })}

      {displayRange && (
        <div
          className={`editor-cycle-band${cycleEnabled ? " is-enabled" : ""}${
            cycleDrag ? " is-dragging" : ""
          }`}
          style={{
            left: previewScaledCssPx(
              beatToPx(displayRange.startBeat, pixelsPerBeat),
            ),
            width: previewScaledCssPx(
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
            aria-valuetext={formatSeekAriaValue(displayRange.startBeat, beatsPerBar)}
            onPointerDown={(event) => beginCycleDrag(event, "start")}
            onKeyDown={(event) => handleCycleHandleKeyDown(event, "start")}
          />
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
            onClick={(event) => {
              event.stopPropagation();
              if (event.detail > 0 && cycleDidMoveRef.current) {
                cycleDidMoveRef.current = false;
                return;
              }
              toggleCycle();
            }}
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
            aria-valuetext={formatSeekAriaValue(displayRange.endBeat, beatsPerBar)}
            onPointerDown={(event) => beginCycleDrag(event, "end")}
            onKeyDown={(event) => handleCycleHandleKeyDown(event, "end")}
          />
        </div>
      )}

      <TimelineRulerPlayhead
        rulerRef={rulerRef}
        pixelsPerBeat={pixelsPerBeat}
        beatsPerBar={beatsPerBar}
      />
    </div>
  );
}
