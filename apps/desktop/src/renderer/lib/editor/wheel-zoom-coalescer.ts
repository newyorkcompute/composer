import { computeHorizontalZoomScroll } from "./zoom";

export interface PendingZoomScroll {
  scrollLeft?: number;
  scrollTop?: number;
}

export interface CoalescedHorizontalWheelZoomOptions {
  getPixelsPerBeat: () => number;
  setPixelsPerBeat: (value: number) => void;
  applyWheelDelta: (current: number, delta: number) => number;
  pendingZoomScroll: { current: PendingZoomScroll | null };
  requestAnimationFrame?: typeof requestAnimationFrame;
  cancelAnimationFrame?: typeof cancelAnimationFrame;
}

export interface AccumulateHorizontalWheelZoomInput {
  pixelsPerBeat: number;
  scrollLeft: number;
  cursorXInViewport: number;
  delta: number;
  applyWheelDelta: (current: number, delta: number) => number;
}

export interface AccumulateHorizontalWheelZoomResult {
  pixelsPerBeat: number;
  scrollLeft: number;
  changed: boolean;
}

/** Pure step used by the coalescer; chains zoom and cursor-anchored scroll. */
export function accumulateHorizontalWheelZoomStep(
  input: AccumulateHorizontalWheelZoomInput,
): AccumulateHorizontalWheelZoomResult {
  const nextPixelsPerBeat = input.applyWheelDelta(
    input.pixelsPerBeat,
    input.delta,
  );
  if (nextPixelsPerBeat === input.pixelsPerBeat) {
    return {
      pixelsPerBeat: input.pixelsPerBeat,
      scrollLeft: input.scrollLeft,
      changed: false,
    };
  }

  return {
    pixelsPerBeat: nextPixelsPerBeat,
    scrollLeft: computeHorizontalZoomScroll(
      input.scrollLeft,
      input.cursorXInViewport,
      input.pixelsPerBeat,
      nextPixelsPerBeat,
    ),
    changed: true,
  };
}

/** Coalesce rapid ctrl/meta wheel zoom to one React update per animation frame. */
export function createCoalescedHorizontalWheelZoom(
  options: CoalescedHorizontalWheelZoomOptions,
) {
  const {
    getPixelsPerBeat,
    setPixelsPerBeat,
    applyWheelDelta,
    pendingZoomScroll,
    requestAnimationFrame: raf = requestAnimationFrame,
    cancelAnimationFrame: cancelRaf = cancelAnimationFrame,
  } = options;

  let livePixelsPerBeat = getPixelsPerBeat();
  let rafId: number | null = null;

  const syncPixelsPerBeat = (value: number) => {
    livePixelsPerBeat = value;
  };

  const flush = () => {
    rafId = null;
    setPixelsPerBeat(livePixelsPerBeat);
  };

  const scheduleFlush = () => {
    if (rafId !== null) return;
    rafId = raf(flush);
  };

  const handleWheel = (event: WheelEvent, sourceEl: HTMLDivElement) => {
    const delta = event.deltaY || event.deltaX;
    if (delta === 0) return;

    event.preventDefault();

    const currentScrollLeft =
      pendingZoomScroll.current?.scrollLeft ?? sourceEl.scrollLeft;
    const rect = sourceEl.getBoundingClientRect();
    const result = accumulateHorizontalWheelZoomStep({
      pixelsPerBeat: livePixelsPerBeat,
      scrollLeft: currentScrollLeft,
      cursorXInViewport: event.clientX - rect.left,
      delta,
      applyWheelDelta,
    });
    if (!result.changed) return;

    pendingZoomScroll.current = {
      ...pendingZoomScroll.current,
      scrollLeft: result.scrollLeft,
    };
    livePixelsPerBeat = result.pixelsPerBeat;
    scheduleFlush();
  };

  const dispose = () => {
    if (rafId === null) return;
    cancelRaf(rafId);
    rafId = null;
  };

  return { handleWheel, syncPixelsPerBeat, dispose };
}
