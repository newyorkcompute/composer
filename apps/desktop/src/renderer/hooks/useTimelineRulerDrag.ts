"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type RefObject, useLayoutEffect } from "react";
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
import { useRafCoalescedWindowPointerSession } from "@/hooks/useRafCoalescedWindowPointerSession";
import type { SnapMode } from "@composer/song/clip-edit";
import { pointerToSeekBeat, pxToBeat } from "@/lib/editor/zoom";
import {
  beginArrangementPointerDrag,
  endArrangementPointerDrag,
} from "@/lib/editor/arrangement-pointer-drag-guard";

type CycleDragMode = "start" | "end" | "move" | "draw";

type CycleDragState = {
  mode: CycleDragMode;
  pointerId: number;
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
  const lastAppliedPointerXRef = useRef<number | null>(null);
  const cycleDragRef = useRef<CycleDragState | null>(null);
  const cyclePreviewRef = useRef<CycleBeatRange | null>(null);
  const cycleDidMoveRef = useRef(false);
  const pixelsPerBeatRef = useRef(pixelsPerBeat);
  useLayoutEffect(() => {
    pixelsPerBeatRef.current = pixelsPerBeat;
  });
  const maxBeatRef = useRef(maxBeat);
  useLayoutEffect(() => {
    maxBeatRef.current = maxBeat;
  });
  const rangeContextRef = useRef(rangeContext);
  useLayoutEffect(() => {
    rangeContextRef.current = rangeContext;
  });
  const setCycleRangeRef = useRef(setCycleRange);
  useLayoutEffect(() => {
    setCycleRangeRef.current = setCycleRange;
  });
  const setCycleEnabledRef = useRef(setCycleEnabled);
  useLayoutEffect(() => {
    setCycleEnabledRef.current = setCycleEnabled;
  });

  const [isScrubbing, setIsScrubbing] = useState(false);
  const [cycleDrag, setCycleDrag] = useState<CycleDragState | null>(null);
  const [cyclePreview, setCyclePreview] = useState<CycleBeatRange | null>(null);

  useEffect(() => {
    cyclePreviewRef.current = cyclePreview;
  }, [cyclePreview]);

  useEffect(() => {
    cycleDragRef.current = cycleDrag;
  }, [cycleDrag]);

  const beatFromClientX = useCallback((clientX: number) => {
    const el = rulerRef.current;
    if (!el) return 0;
    return pointerToSeekBeat(
      clientX,
      el.getBoundingClientRect().left,
      pixelsPerBeatRef.current,
      maxBeatRef.current,
    );
  }, [rulerRef]);

  const applyCycleDrag = useCallback((drag: CycleDragState, clientX: number) => {
    const { mode, startRange, startClientX } = drag;
    let nextRange: CycleBeatRange;

    if (mode === "draw") {
      nextRange = drawCycleRange(
        drag.anchorBeat ?? startRange.startBeat,
        beatFromClientX(clientX),
        rangeContextRef.current,
      );
    } else if (mode === "start") {
      nextRange = resizeCycleRangeStart(
        startRange,
        beatFromClientX(clientX),
        rangeContextRef.current,
      );
    } else if (mode === "end") {
      nextRange = resizeCycleRangeEnd(
        startRange,
        beatFromClientX(clientX),
        rangeContextRef.current,
      );
    } else {
      const deltaBeat = pxToBeat(clientX - startClientX, pixelsPerBeatRef.current);
      nextRange = moveCycleRange(startRange, deltaBeat, rangeContextRef.current);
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
          } else if (active.mode === "move" || active.mode === "draw") {
            return;
          }
          queueCycleDrag(client.clientX);
        },
        onUp: (client) => {
          const active = cycleDragRef.current;
          if (!active) return;

          // move/draw ignore sub-threshold motion during pointermove — do not flush a
          // click-sized offset into the preview on pointerup.
          const shouldFlushPreview =
            cycleDidMoveRef.current ||
            (active.mode !== "move" && active.mode !== "draw");
          if (shouldFlushPreview) {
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
            setCycleRangeRef.current(snapCycleRange(preview, rangeContextRef.current));
            setCycleEnabledRef.current(true);
            return;
          }

          if (!preview) return;
          const snapped = snapCycleRange(preview, rangeContextRef.current);
          if (
            snapped.startBeat === active.startRange.startBeat &&
            snapped.endBeat === active.startRange.endBeat
          ) {
            return;
          }
          setCycleRangeRef.current(snapped);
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
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startRange: initialPreview,
      });
    },
    [beginCyclePointerSession, cyclePreview, cycleRange],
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
        pixelsPerBeatRef.current,
        maxBeatRef.current,
      );
      seek(beat);
    },
    [rulerRef, seek],
  );

  const applyPointerSeek = useCallback(
    (clientX: number) => {
      if (lastAppliedPointerXRef.current === clientX) return;
      lastAppliedPointerXRef.current = clientX;
      seekFromPointer(clientX);
    },
    [seekFromPointer],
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
            pointerId: e.pointerId,
            startClientX: e.clientX,
            startRange: { startBeat: anchorBeat, endBeat: anchorBeat },
            anchorBeat,
          },
          { capturePointer: false },
        );
        return;
      }

      didDragRef.current = false;
      lastAppliedPointerXRef.current = null;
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
      queuePointerSeek(e.clientX);
    },
    [queuePointerSeek],
  );

  const handlePointerCancel = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      scrubCoalescerRef.current!.cancel();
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
    isCycleTarget,
  };
}
