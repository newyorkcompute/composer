"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type RefObject, useLayoutEffect } from "react";
import { createPointerClientXCoalescer } from "@/lib/editor/pointer-client-x-coalescer";
import {
  CYCLE_LANE_HEIGHT_PX,
  drawCycleRange,
  hasExceededCycleRangeHorizontalDragThreshold,
  moveCycleRange,
  pullToBarLine,
  resizeCycleRangeEnd,
  resizeCycleRangeStart,
  snapCycleRange,
  type CycleBeatRange,
  type CycleRangeContext,
} from "@/lib/editor/cycle-range-edit";
import { useRafCoalescedWindowPointerSession } from "@/hooks/useRafCoalescedWindowPointerSession";
import { snapBeatForMode, snapBeatsForMode, type SnapMode } from "@composer/song/clip-edit";
import { clampBeat, pointerToSeekBeat, pxToBeat } from "@/lib/editor/zoom";
import {
  beginArrangementPointerDrag,
  endArrangementPointerDrag,
} from "@/lib/editor/arrangement-pointer-drag-guard";

type CycleDragMode = "start" | "end" | "move" | "draw";

type CycleDragState = {
  mode: CycleDragMode;
  startClientX: number;
  startRange: CycleBeatRange;
  /** Fixed beat the range grows from when drawing a new cycle range. */
  anchorBeat?: number;
};

export type UseTimelineRulerDragOptions = {
  rulerRef: RefObject<HTMLDivElement | null>;
  pixelsPerBeat: number;
  maxBeat: number;
  beatsPerBar: number;
  rangeContext: CycleRangeContext;
  cycleRange: CycleBeatRange | null;
  setCycleRange: (range: CycleBeatRange) => void;
  setCycleEnabled: (enabled: boolean) => void;
  toggleCycle: () => void;
  seek: (beat: number) => void;
  snapMode: SnapMode;
};

export function useTimelineRulerDrag({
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
}: UseTimelineRulerDragOptions) {
  const beginWindowPointerSession = useRafCoalescedWindowPointerSession();
  const didDragRef = useRef(false);
  const lastSoughtBeatRef = useRef<number | null>(null);
  const scrubIgnoresGridRef = useRef(false);
  const cycleDragRef = useRef<CycleDragState | null>(null);
  const cyclePreviewRef = useRef<CycleBeatRange | null>(null);
  const cycleDidMoveRef = useRef(false);
  const latest = useRef({
    pixelsPerBeat,
    maxBeat,
    rangeContext,
    setCycleRange,
    setCycleEnabled,
  });
  useLayoutEffect(() => {
    latest.current = {
      pixelsPerBeat,
      maxBeat,
      rangeContext,
      setCycleRange,
      setCycleEnabled,
    };
  });

  const [isScrubbing, setIsScrubbing] = useState(false);
  const [cycleDrag, setCycleDrag] = useState<CycleDragState | null>(null);
  const [cyclePreview, setCyclePreview] = useState<CycleBeatRange | null>(null);

  const beatFromClientX = useCallback((clientX: number) => {
    const el = rulerRef.current;
    if (!el) return 0;
    return pointerToSeekBeat(
      clientX,
      el.getBoundingClientRect().left,
      latest.current.pixelsPerBeat,
      latest.current.maxBeat,
    );
  }, [rulerRef]);

  const applyCycleDrag = useCallback((drag: CycleDragState, clientX: number) => {
    const { mode, startRange, startClientX } = drag;
    const { pixelsPerBeat, rangeContext } = latest.current;
    // Edges move with the pointer from where they were, wherever they were grabbed.
    const deltaBeat = pxToBeat(clientX - startClientX, pixelsPerBeat);
    const pull = (beat: number) => pullToBarLine(beat, pixelsPerBeat, rangeContext);
    let nextRange: CycleBeatRange;

    if (mode === "draw") {
      nextRange = drawCycleRange(
        pull(drag.anchorBeat ?? startRange.startBeat),
        pull(beatFromClientX(clientX)),
        rangeContext,
      );
    } else if (mode === "start") {
      nextRange = resizeCycleRangeStart(
        startRange,
        pull(startRange.startBeat + deltaBeat),
        rangeContext,
      );
    } else if (mode === "end") {
      nextRange = resizeCycleRangeEnd(
        startRange,
        pull(startRange.endBeat + deltaBeat),
        rangeContext,
      );
    } else {
      nextRange = moveCycleRange(startRange, deltaBeat, rangeContext);
    }

    setCyclePreview(nextRange);
    cyclePreviewRef.current = nextRange;
  }, [beatFromClientX]);

  const handleCoalescedCycleDrag = useCallback((clientX: number) => {
    const drag = cycleDragRef.current;
    if (drag) applyCycleDrag(drag, clientX);
  }, [applyCycleDrag]);
  const applyCycleDragRef = useRef(handleCoalescedCycleDrag);
  useLayoutEffect(() => {
    applyCycleDragRef.current = handleCoalescedCycleDrag;
  });
  const cycleCoalescerRef = useRef<ReturnType<typeof createPointerClientXCoalescer> | null>(
    null,
  );
  if (cycleCoalescerRef.current === null) {
    cycleCoalescerRef.current = createPointerClientXCoalescer((clientX) =>
      applyCycleDragRef.current(clientX),
    );
  }

  const queueCycleDrag = useCallback((clientX: number) => {
    cycleCoalescerRef.current!.queue(clientX);
  }, []);

  const flushCycleDrag = useCallback((clientX: number) => {
    cycleCoalescerRef.current!.flush(clientX);
  }, []);

  const clearCycleDrag = useCallback(() => {
    cycleCoalescerRef.current!.cancel();
    // Keep cycleDidMoveRef until handleCycleBodyClick can suppress the
    // synthesized click after a body drag (clearing here would toggle cycle).
    cycleDragRef.current = null;
    cyclePreviewRef.current = null;
    setCycleDrag(null);
    setCyclePreview(null);
    endArrangementPointerDrag();
  }, []);

  const beginCyclePointerSession = useCallback(
    (
      event: React.PointerEvent<HTMLElement>,
      dragState: CycleDragState,
      options?: { capturePointer?: boolean },
    ) => {
      beginArrangementPointerDrag();
      cycleDragRef.current = dragState;
      setCycleDrag(dragState);

      beginWindowPointerSession({
        pointerId: event.pointerId,
        startClient: { clientX: event.clientX, clientY: event.clientY },
        captureTarget: event.currentTarget,
        capturePointer: options?.capturePointer ?? true,
        moveListenerOptions: { passive: false },
        coalesceMoves: false,
        onMove: (client) => {
          const active = cycleDragRef.current;
          if (!active) return;
          const exceededDragThreshold = hasExceededCycleRangeHorizontalDragThreshold(
            active.startClientX,
            client.clientX,
          );
          if (exceededDragThreshold) {
            cycleDidMoveRef.current = true;
          } else if (!cycleDidMoveRef.current) {
            return;
          }
          queueCycleDrag(client.clientX);
        },
        onUp: (client) => {
          const active = cycleDragRef.current;
          if (!active) return;

          // A click, or a movement as small as one, changes nothing.
          if (cycleDidMoveRef.current) {
            flushCycleDrag(client.clientX);
          } else {
            cycleCoalescerRef.current!.cancel();
          }
          const preview = cyclePreviewRef.current;
          const didMove = cycleDidMoveRef.current;
          clearCycleDrag();

          if (active.mode === "draw") {
            // A plain click in the lane (no drag) leaves the cycle untouched.
            if (!didMove || !preview) return;
            latest.current.setCycleRange(snapCycleRange(preview, latest.current.rangeContext));
            latest.current.setCycleEnabled(true);
            return;
          }

          if (!preview) return;
          const snapped = snapCycleRange(preview, latest.current.rangeContext);
          if (
            snapped.startBeat === active.startRange.startBeat &&
            snapped.endBeat === active.startRange.endBeat
          ) {
            return;
          }
          latest.current.setCycleRange(snapped);
        },
        onCancel: () => {
          cycleDidMoveRef.current = false;
          clearCycleDrag();
        },
      });
    },
    [
      beginWindowPointerSession,
      clearCycleDrag,
      flushCycleDrag,
      queueCycleDrag,
    ],
  );

  const beginCycleDrag = useCallback(
    (event: ReactPointerEvent<HTMLElement>, mode: CycleDragMode) => {
      if (event.button !== 0 || !cycleRange) return;
      event.preventDefault();
      event.stopPropagation();
      cycleDidMoveRef.current = false;
      const initialPreview = cyclePreview ?? cycleRange;
      cyclePreviewRef.current = initialPreview;
      setCyclePreview(initialPreview);
      beginCyclePointerSession(event, {
        mode,
        startClientX: event.clientX,
        startRange: initialPreview,
      });
    },
    [beginCyclePointerSession, cyclePreview, cycleRange],
  );

  const isCycleTarget = useCallback((target: EventTarget | null) => {
    return target instanceof Element && Boolean(target.closest(".editor-cycle-band"));
  }, []);

  const applyPointerSeek = useCallback(
    (clientX: number) => {
      if (!rulerRef.current) return;
      const { maxBeat, rangeContext } = latest.current;
      const pointerBeat = beatFromClientX(clientX);
      // The song can end between two grid lines.
      const beat = scrubIgnoresGridRef.current
        ? pointerBeat
        : clampBeat(
            snapBeatForMode(pointerBeat, rangeContext.snapMode, rangeContext.beatsPerBar),
            maxBeat,
          );
      // Seeking again within a grid step would restart what is playing.
      if (lastSoughtBeatRef.current === beat) return;
      lastSoughtBeatRef.current = beat;
      seek(beat);
    },
    [beatFromClientX, rulerRef, seek],
  );

  const applyPointerSeekRef = useRef(applyPointerSeek);
  useLayoutEffect(() => {
    applyPointerSeekRef.current = applyPointerSeek;
  });
  const scrubCoalescerRef = useRef<ReturnType<typeof createPointerClientXCoalescer> | null>(
    null,
  );
  if (scrubCoalescerRef.current === null) {
    scrubCoalescerRef.current = createPointerClientXCoalescer((clientX) =>
      applyPointerSeekRef.current(clientX),
    );
  }

  const queuePointerSeek = useCallback((clientX: number) => {
    scrubCoalescerRef.current!.queue(clientX);
  }, []);

  const flushPointerSeek = useCallback((clientX: number) => {
    scrubCoalescerRef.current!.flush(clientX);
  }, []);

  useEffect(
    () => () => {
      scrubCoalescerRef.current!.dispose();
      cycleCoalescerRef.current!.dispose();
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
        beginCyclePointerSession(
          e,
          {
            mode: "draw",
            startClientX: e.clientX,
            startRange: { startBeat: anchorBeat, endBeat: anchorBeat },
            anchorBeat,
          },
          { capturePointer: false },
        );
        return;
      }

      didDragRef.current = false;
      lastSoughtBeatRef.current = null;
      scrubIgnoresGridRef.current = e.metaKey || e.ctrlKey;
      setIsScrubbing(true);
      e.currentTarget.setPointerCapture(e.pointerId);
      applyPointerSeek(e.clientX);
    },
    [applyPointerSeek, beatFromClientX, beginCyclePointerSession, isCycleTarget],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      didDragRef.current = true;
      scrubIgnoresGridRef.current = e.metaKey || e.ctrlKey;
      queuePointerSeek(e.clientX);
    },
    [queuePointerSeek],
  );

  const handlePointerCancel = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      scrubCoalescerRef.current!.cancel();
      lastSoughtBeatRef.current = null;
      e.currentTarget.releasePointerCapture(e.pointerId);
      setIsScrubbing(false);
    },
    [],
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      scrubIgnoresGridRef.current = e.metaKey || e.ctrlKey;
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
    (event: ReactKeyboardEvent<HTMLElement>, mode: CycleDragMode) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      event.stopPropagation();
      nudgeCycleRange(mode, event.key === "ArrowLeft" ? -1 : 1);
    },
    [nudgeCycleRange],
  );

  const handleCycleBodyClick = useCallback(
    (event: ReactMouseEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      if (event.detail > 0 && cycleDidMoveRef.current) {
        cycleDidMoveRef.current = false;
        return;
      }
      toggleCycle();
    },
    [toggleCycle],
  );

  const displayRange = cyclePreview ?? cycleRange;

  return {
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
  };
}
