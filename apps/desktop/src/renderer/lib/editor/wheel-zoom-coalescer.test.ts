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
});
