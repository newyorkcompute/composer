import { describe, expect, it, vi } from "vitest";
import {
  accumulateHorizontalWheelZoomStep,
  createCoalescedHorizontalWheelZoom,
} from "./wheel-zoom-coalescer";
import { clampPixelsPerBeat, wheelZoomFactor } from "./zoom";

const applyArrangementWheelDelta = (current: number, delta: number) =>
  clampPixelsPerBeat(current * wheelZoomFactor(delta));

describe("accumulateHorizontalWheelZoomStep", () => {
  it("accumulates zoom factors across sequential steps", () => {
    const factor = wheelZoomFactor(-1);
    const first = accumulateHorizontalWheelZoomStep({
      pixelsPerBeat: 24,
      scrollLeft: 100,
      cursorXInViewport: 80,
      delta: -1,
      applyWheelDelta: applyArrangementWheelDelta,
    });
    expect(first.changed).toBe(true);
    expect(first.pixelsPerBeat).toBeCloseTo(24 * factor);

    const second = accumulateHorizontalWheelZoomStep({
      pixelsPerBeat: first.pixelsPerBeat,
      scrollLeft: first.scrollLeft,
      cursorXInViewport: 80,
      delta: -1,
      applyWheelDelta: applyArrangementWheelDelta,
    });
    expect(second.changed).toBe(true);
    expect(second.pixelsPerBeat).toBeCloseTo(24 * factor * factor);
  });

  it("keeps the beat under the cursor stable when chaining scroll", () => {
    const anchor = 80;
    const first = accumulateHorizontalWheelZoomStep({
      pixelsPerBeat: 24,
      scrollLeft: 120,
      cursorXInViewport: anchor,
      delta: -1,
      applyWheelDelta: applyArrangementWheelDelta,
    });
    const beatAfterFirst =
      (first.scrollLeft + anchor) / first.pixelsPerBeat;

    const second = accumulateHorizontalWheelZoomStep({
      pixelsPerBeat: first.pixelsPerBeat,
      scrollLeft: first.scrollLeft,
      cursorXInViewport: anchor,
      delta: -1,
      applyWheelDelta: applyArrangementWheelDelta,
    });
    const beatAfterSecond =
      (second.scrollLeft + anchor) / second.pixelsPerBeat;

    expect(beatAfterSecond).toBeCloseTo(beatAfterFirst);
  });

  it("returns unchanged state at zoom limits", () => {
    const result = accumulateHorizontalWheelZoomStep({
      pixelsPerBeat: 64,
      scrollLeft: 40,
      cursorXInViewport: 20,
      delta: -1,
      applyWheelDelta: applyArrangementWheelDelta,
    });
    expect(result.changed).toBe(false);
    expect(result.pixelsPerBeat).toBe(64);
    expect(result.scrollLeft).toBe(40);
  });
});

describe("createCoalescedHorizontalWheelZoom", () => {
  it("flushes at most once per animation frame with accumulated zoom", () => {
    const pendingZoomScroll = { current: null as { scrollLeft?: number } | null };
    const setPixelsPerBeat = vi.fn();
    const rafCallbacks: FrameRequestCallback[] = [];
    const coalescer = createCoalescedHorizontalWheelZoom({
      getPixelsPerBeat: () => 24,
      setPixelsPerBeat,
      applyWheelDelta: applyArrangementWheelDelta,
      pendingZoomScroll,
      requestAnimationFrame: (cb) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      },
      cancelAnimationFrame: vi.fn(),
    });

    const sourceEl = {
      scrollLeft: 100,
      getBoundingClientRect: () => ({ left: 50 }),
    } as HTMLDivElement;

    const makeWheel = (deltaY: number): WheelEvent =>
      ({
        deltaY,
        deltaX: 0,
        clientX: 130,
        preventDefault: vi.fn(),
      }) as unknown as WheelEvent;

    coalescer.handleWheel(makeWheel(-1), sourceEl);
    coalescer.handleWheel(makeWheel(-1), sourceEl);
    expect(setPixelsPerBeat).not.toHaveBeenCalled();
    expect(rafCallbacks).toHaveLength(1);

    rafCallbacks[0]!(0);
    expect(setPixelsPerBeat).toHaveBeenCalledOnce();
    const factor = wheelZoomFactor(-1);
    expect(setPixelsPerBeat).toHaveBeenCalledWith(
      clampPixelsPerBeat(24 * factor * factor),
    );
    expect(pendingZoomScroll.current?.scrollLeft).toBeDefined();
  });

  it("prevents default even when delta is zero so pinch is not stolen by page zoom", () => {
    const preventDefault = vi.fn();
    const setPixelsPerBeat = vi.fn();
    const coalescer = createCoalescedHorizontalWheelZoom({
      getPixelsPerBeat: () => 24,
      setPixelsPerBeat,
      applyWheelDelta: applyArrangementWheelDelta,
      pendingZoomScroll: { current: null },
      requestAnimationFrame: vi.fn(),
      cancelAnimationFrame: vi.fn(),
    });

    coalescer.handleWheel(
      {
        deltaY: 0,
        deltaX: 0,
        clientX: 40,
        preventDefault,
      } as unknown as WheelEvent,
      {
        scrollLeft: 0,
        getBoundingClientRect: () => ({ left: 0 }),
      } as HTMLDivElement,
    );

    expect(preventDefault).toHaveBeenCalledOnce();
    expect(setPixelsPerBeat).not.toHaveBeenCalled();
  });

  it("cancels a pending animation frame on dispose", () => {
    const cancelAnimationFrame = vi.fn();
    const coalescer = createCoalescedHorizontalWheelZoom({
      getPixelsPerBeat: () => 24,
      setPixelsPerBeat: vi.fn(),
      applyWheelDelta: applyArrangementWheelDelta,
      pendingZoomScroll: { current: null },
      requestAnimationFrame: () => 7,
      cancelAnimationFrame,
    });

    const sourceEl = {
      scrollLeft: 0,
      getBoundingClientRect: () => ({ left: 0 }),
    } as HTMLDivElement;

    coalescer.handleWheel(
      {
        deltaY: -1,
        deltaX: 0,
        clientX: 40,
        preventDefault: vi.fn(),
      } as unknown as WheelEvent,
      sourceEl,
    );

    coalescer.dispose();
    expect(cancelAnimationFrame).toHaveBeenCalledWith(7);
  });

  describe("preview mode", () => {
    const makeSourceEl = (scrollLeft = 100) =>
      ({
        scrollLeft,
        getBoundingClientRect: () => ({ left: 50 }),
      }) as HTMLDivElement;

    const makeWheel = (deltaY: number, clientX = 130): WheelEvent =>
      ({
        deltaY,
        deltaX: 0,
        clientX,
        preventDefault: vi.fn(),
      }) as unknown as WheelEvent;

    const createPreviewCoalescer = (overrides?: {
      getPixelsPerBeat?: () => number;
      commitDelayMs?: number;
    }) => {
      const pendingZoomScroll = { current: null as { scrollLeft?: number } | null };
      const setPixelsPerBeat = vi.fn();
      const previewZoom = vi.fn();
      const clearZoomPreview = vi.fn();
      const rafCallbacks: FrameRequestCallback[] = [];
      const idleTimers = new Map<
        number,
        { callback: () => void; cancelled: boolean }
      >();
      let nextIdleTimerId = 0;

      const coalescer = createCoalescedHorizontalWheelZoom({
        getPixelsPerBeat: overrides?.getPixelsPerBeat ?? (() => 24),
        setPixelsPerBeat,
        applyWheelDelta: applyArrangementWheelDelta,
        pendingZoomScroll,
        previewZoom,
        clearZoomPreview,
        commitDelayMs: overrides?.commitDelayMs ?? 80,
        requestAnimationFrame: (cb) => {
          rafCallbacks.push(cb);
          return rafCallbacks.length;
        },
        cancelAnimationFrame: vi.fn(),
        setTimeout: (cb) => {
          nextIdleTimerId += 1;
          idleTimers.set(nextIdleTimerId, {
            callback: cb,
            cancelled: false,
          });
          return nextIdleTimerId as unknown as ReturnType<typeof setTimeout>;
        },
        clearTimeout: (id) => {
          const timer = idleTimers.get(id as unknown as number);
          if (timer) timer.cancelled = true;
        },
      });

      const flushIdle = (id?: number) => {
        const timerId = id ?? nextIdleTimerId;
        const timer = idleTimers.get(timerId);
        if (!timer || timer.cancelled) return;
        timer.callback();
      };

      return {
        coalescer,
        pendingZoomScroll,
        setPixelsPerBeat,
        previewZoom,
        clearZoomPreview,
        rafCallbacks,
        idleTimers,
        flushRaf: () => rafCallbacks[rafCallbacks.length - 1]?.(0),
        flushIdle,
      };
    };

    it("coalesces preview updates to one call per animation frame", () => {
      const {
        coalescer,
        setPixelsPerBeat,
        previewZoom,
        rafCallbacks,
        flushRaf,
        pendingZoomScroll,
      } = createPreviewCoalescer();

      const sourceEl = makeSourceEl();
      coalescer.handleWheel(makeWheel(-1), sourceEl);
      coalescer.handleWheel(makeWheel(-1), sourceEl);

      expect(setPixelsPerBeat).not.toHaveBeenCalled();
      expect(previewZoom).not.toHaveBeenCalled();
      expect(rafCallbacks).toHaveLength(1);

      flushRaf();

      expect(previewZoom).toHaveBeenCalledOnce();
      const factor = wheelZoomFactor(-1);
      const expectedLive = clampPixelsPerBeat(24 * factor * factor);
      expect(previewZoom).toHaveBeenCalledWith(
        expectedLive / 24,
        pendingZoomScroll.current?.scrollLeft,
      );
      expect(setPixelsPerBeat).not.toHaveBeenCalled();
    });

    it("commits React state once after the idle delay", () => {
      const {
        coalescer,
        setPixelsPerBeat,
        previewZoom,
        flushRaf,
        flushIdle,
      } = createPreviewCoalescer();

      const sourceEl = makeSourceEl();
      coalescer.handleWheel(makeWheel(-1), sourceEl);
      flushRaf();
      expect(setPixelsPerBeat).not.toHaveBeenCalled();
      expect(previewZoom).toHaveBeenCalledOnce();

      coalescer.handleWheel(makeWheel(-1), sourceEl);
      flushRaf();
      expect(previewZoom).toHaveBeenCalledTimes(2);
      expect(setPixelsPerBeat).not.toHaveBeenCalled();

      flushIdle();

      expect(setPixelsPerBeat).toHaveBeenCalledOnce();
      const factor = wheelZoomFactor(-1);
      expect(setPixelsPerBeat).toHaveBeenCalledWith(
        clampPixelsPerBeat(24 * factor * factor),
      );
    });

    it("finalizePreview discards live preview without committing React state", () => {
      const {
        coalescer,
        setPixelsPerBeat,
        previewZoom,
        clearZoomPreview,
        pendingZoomScroll,
        flushRaf,
      } = createPreviewCoalescer();

      const sourceEl = makeSourceEl();
      coalescer.handleWheel(makeWheel(-1), sourceEl);
      flushRaf();
      expect(previewZoom).toHaveBeenCalledOnce();
      expect(setPixelsPerBeat).not.toHaveBeenCalled();

      pendingZoomScroll.current = { scrollLeft: 42 };
      coalescer.finalizePreview();

      expect(setPixelsPerBeat).not.toHaveBeenCalled();
      expect(clearZoomPreview).toHaveBeenCalledOnce();
      expect(pendingZoomScroll.current).toBeNull();
    });

    it("resets the idle timer on each handled wheel event", () => {
      const {
        coalescer,
        setPixelsPerBeat,
        flushRaf,
        flushIdle,
        idleTimers,
      } = createPreviewCoalescer();

      const sourceEl = makeSourceEl();
      coalescer.handleWheel(makeWheel(-1), sourceEl);
      flushRaf();
      expect(idleTimers.size).toBe(1);

      coalescer.handleWheel(makeWheel(-1), sourceEl);
      flushRaf();
      expect(idleTimers.size).toBe(2);
      expect(idleTimers.get(1)?.cancelled).toBe(true);

      flushIdle(2);
      expect(setPixelsPerBeat).toHaveBeenCalledOnce();
    });

    it("clears a preview that returns to the committed zoom", () => {
      const pendingZoomScroll = {
        current: null as { scrollLeft?: number } | null,
      };
      const setPixelsPerBeat = vi.fn();
      const clearZoomPreview = vi.fn();
      let idleCallback: (() => void) | null = null;
      let rafCallback: FrameRequestCallback | null = null;
      const coalescer = createCoalescedHorizontalWheelZoom({
        getPixelsPerBeat: () => 24,
        setPixelsPerBeat,
        applyWheelDelta: (current, delta) =>
          delta < 0 ? current + 1 : current - 1,
        pendingZoomScroll,
        previewZoom: vi.fn(),
        clearZoomPreview,
        requestAnimationFrame: (callback) => {
          rafCallback = callback;
          return 1;
        },
        cancelAnimationFrame: vi.fn(),
        setTimeout: (callback) => {
          idleCallback = callback;
          return 1 as unknown as ReturnType<typeof setTimeout>;
        },
        clearTimeout: vi.fn(),
      });

      const sourceEl = makeSourceEl();
      coalescer.handleWheel(makeWheel(-1), sourceEl);
      (rafCallback as FrameRequestCallback | null)?.(0);
      coalescer.handleWheel(makeWheel(1), sourceEl);
      (rafCallback as FrameRequestCallback | null)?.(0);
      (idleCallback as (() => void) | null)?.();

      expect(setPixelsPerBeat).not.toHaveBeenCalled();
      expect(clearZoomPreview).toHaveBeenCalledOnce();
      expect(pendingZoomScroll.current).toBeNull();
    });

    it("syncPixelsPerBeat clears preview and prevents stale idle commits", () => {
      const {
        coalescer,
        setPixelsPerBeat,
        clearZoomPreview,
        flushRaf,
        flushIdle,
      } = createPreviewCoalescer();

      const sourceEl = makeSourceEl();
      coalescer.handleWheel(makeWheel(-1), sourceEl);
      flushRaf();

      const factor = wheelZoomFactor(-1);
      const committed = clampPixelsPerBeat(24 * factor);
      coalescer.syncPixelsPerBeat(committed);

      expect(clearZoomPreview).toHaveBeenCalledOnce();
      expect(setPixelsPerBeat).not.toHaveBeenCalled();

      flushIdle();
      expect(setPixelsPerBeat).not.toHaveBeenCalled();
    });

    it("dispose cancels rAF, idle timer, and clears preview", () => {
      const cancelAnimationFrame = vi.fn();
      const cancelTimeout = vi.fn();
      const pendingZoomScroll = { current: null as { scrollLeft?: number } | null };
      const previewZoom = vi.fn();
      const clearZoomPreview = vi.fn();
      let idleTimerId = 0;

      const coalescer = createCoalescedHorizontalWheelZoom({
        getPixelsPerBeat: () => 24,
        setPixelsPerBeat: vi.fn(),
        applyWheelDelta: applyArrangementWheelDelta,
        pendingZoomScroll,
        previewZoom,
        clearZoomPreview,
        requestAnimationFrame: () => 7,
        cancelAnimationFrame,
        setTimeout: () => {
          idleTimerId += 1;
          return idleTimerId as unknown as ReturnType<typeof setTimeout>;
        },
        clearTimeout: cancelTimeout,
      });

      const sourceEl = makeSourceEl();
      coalescer.handleWheel(makeWheel(-1), sourceEl);

      coalescer.dispose();

      expect(cancelAnimationFrame).toHaveBeenCalledWith(7);
      expect(cancelTimeout).toHaveBeenCalledWith(1);
      expect(clearZoomPreview).toHaveBeenCalledOnce();
    });
  });
});
