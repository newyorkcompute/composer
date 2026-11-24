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
  previewZoom?: (scale: number, scrollLeft: number) => void;
  clearZoomPreview?: () => void;
  commitDelayMs?: number;
  requestAnimationFrame?: typeof requestAnimationFrame;
  cancelAnimationFrame?: typeof cancelAnimationFrame;
  setTimeout?: (
    callback: () => void,
    delayMs: number,
  ) => ReturnType<typeof setTimeout>;
  clearTimeout?: (timerId: ReturnType<typeof setTimeout>) => void;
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

const DEFAULT_COMMIT_DELAY_MS = 80;

/** Drive live wheel zoom on rAF, with optional compositor preview and idle commit. */
export function createCoalescedHorizontalWheelZoom(
  options: CoalescedHorizontalWheelZoomOptions,
) {
  const {
    getPixelsPerBeat,
    setPixelsPerBeat,
    applyWheelDelta,
    pendingZoomScroll,
    previewZoom,
    clearZoomPreview,
    commitDelayMs = DEFAULT_COMMIT_DELAY_MS,
    requestAnimationFrame: raf = requestAnimationFrame,
    cancelAnimationFrame: cancelRaf = cancelAnimationFrame,
    setTimeout: scheduleTimeout = setTimeout,
    clearTimeout: cancelTimeout = clearTimeout,
  } = options;

  const previewMode = previewZoom !== undefined && clearZoomPreview !== undefined;

  let committedPixelsPerBeat = getPixelsPerBeat();
  let livePixelsPerBeat = committedPixelsPerBeat;
  let latestPendingScrollLeft = 0;
  let rafId: number | null = null;
  let idleTimerId: ReturnType<typeof setTimeout> | null = null;

  const cancelIdleTimer = () => {
    if (idleTimerId === null) return;
    cancelTimeout(idleTimerId);
    idleTimerId = null;
  };

  const scheduleIdleCommit = () => {
    if (!previewMode) return;
    cancelIdleTimer();
    idleTimerId = scheduleTimeout(() => {
      idleTimerId = null;
      if (livePixelsPerBeat === committedPixelsPerBeat) {
        pendingZoomScroll.current = null;
        clearZoomPreview!();
        return;
      }
      setPixelsPerBeat(livePixelsPerBeat);
    }, commitDelayMs);
  };

  const flush = () => {
    rafId = null;
    if (previewMode) {
      previewZoom!(
        livePixelsPerBeat / committedPixelsPerBeat,
        latestPendingScrollLeft,
      );
      return;
    }
    setPixelsPerBeat(livePixelsPerBeat);
  };

  const scheduleFlush = () => {
    if (rafId !== null) return;
    rafId = raf(flush);
  };

  const handleWheel = (event: WheelEvent, sourceEl: HTMLDivElement) => {
    event.preventDefault();
    const delta = event.deltaY || event.deltaX;
    if (delta === 0) return;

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
    latestPendingScrollLeft = result.scrollLeft;
    livePixelsPerBeat = result.pixelsPerBeat;
    scheduleFlush();
    scheduleIdleCommit();
  };

  const syncPixelsPerBeat = (value: number) => {
    cancelIdleTimer();
    committedPixelsPerBeat = value;
    livePixelsPerBeat = value;
    if (previewMode) {
      clearZoomPreview!();
    }
  };

  const dispose = () => {
    if (rafId !== null) {
      cancelRaf(rafId);
      rafId = null;
    }
    cancelIdleTimer();
    if (previewMode) {
      clearZoomPreview!();
    }
  };

  const finalizePreview = () => {
    if (rafId !== null) {
      cancelRaf(rafId);
      rafId = null;
    }
    cancelIdleTimer();
    livePixelsPerBeat = committedPixelsPerBeat;
    pendingZoomScroll.current = null;
    if (previewMode) {
      clearZoomPreview!();
    }
  };

  return { handleWheel, syncPixelsPerBeat, finalizePreview, dispose };
}
