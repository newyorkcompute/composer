/**
 * Hook unit-test pattern (no renderHook / jsdom):
 * - Export a pure or imperative helper from the hook module that mirrors ref lifecycle.
 * - Stub `window`, `requestAnimationFrame`, and `cancelAnimationFrame` like
 *   `window-pointer-session.test.ts`.
 * - Assert session cleanup, coalescing, and coordinate mapping on the helper.
 *
 * Gesture hooks (marquee, piano-roll drag) compose `useRafCoalescedWindowPointerSession`;
 * low-level RAF/threshold behavior lives in `createWindowPointerSession` tests.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createWindowPointerSessionHolder } from "./useRafCoalescedWindowPointerSession";

function createCaptureTarget() {
  return {
    setPointerCapture: vi.fn(),
  } as unknown as HTMLElement;
}

type PointerListener = (event: PointerEvent) => void;

function createWindowStub() {
  const listeners = new Map<string, PointerListener[]>();

  const windowStub = {
    addEventListener: (
      type: string,
      listener: EventListenerOrEventListenerObject,
      _options?: AddEventListenerOptions,
    ) => {
      const handler =
        typeof listener === "function"
          ? (listener as PointerListener)
          : (listener.handleEvent.bind(listener) as PointerListener);
      const typeListeners = listeners.get(type) ?? [];
      typeListeners.push(handler);
      listeners.set(type, typeListeners);
    },
    removeEventListener: (
      type: string,
      listener: EventListenerOrEventListenerObject,
      _options?: AddEventListenerOptions,
    ) => {
      const handler =
        typeof listener === "function"
          ? (listener as PointerListener)
          : (listener.handleEvent.bind(listener) as PointerListener);
      const typeListeners = listeners.get(type) ?? [];
      listeners.set(
        type,
        typeListeners.filter((entry) => entry !== handler),
      );
    },
    dispatchPointerEvent: (
      type: "pointermove" | "pointerup" | "pointercancel",
      init: { pointerId: number; clientX: number; clientY: number },
    ) => {
      const event = {
        type,
        pointerId: init.pointerId,
        clientX: init.clientX,
        clientY: init.clientY,
      } as PointerEvent;
      for (const listener of listeners.get(type) ?? []) {
        listener(event);
      }
    },
  };

  return windowStub;
}

let windowStub: ReturnType<typeof createWindowStub>;

describe("createWindowPointerSessionHolder", () => {
  beforeEach(() => {
    windowStub = createWindowStub();
    vi.stubGlobal("window", windowStub);
    vi.stubGlobal("requestAnimationFrame", vi.fn());
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("disposes the previous session when beginSession is called again", () => {
    const holder = createWindowPointerSessionHolder();
    const firstOnUp = vi.fn();
    const secondOnUp = vi.fn();

    holder.beginSession({
      pointerId: 1,
      startClient: { clientX: 0, clientY: 0 },
      captureTarget: createCaptureTarget(),
      onUp: firstOnUp,
    });

    holder.beginSession({
      pointerId: 2,
      startClient: { clientX: 0, clientY: 0 },
      captureTarget: createCaptureTarget(),
      onUp: secondOnUp,
    });

    windowStub.dispatchPointerEvent("pointerup", {
      pointerId: 1,
      clientX: 0,
      clientY: 0,
    });
    expect(firstOnUp).not.toHaveBeenCalled();

    windowStub.dispatchPointerEvent("pointerup", {
      pointerId: 2,
      clientX: 4,
      clientY: 0,
    });
    expect(secondOnUp).toHaveBeenCalledTimes(1);
    expect(secondOnUp).toHaveBeenCalledWith(
      { clientX: 4, clientY: 0 },
      { didExceedThreshold: false },
    );
  });

  it("dispose removes listeners so later pointer events are ignored", () => {
    const holder = createWindowPointerSessionHolder();
    const onUp = vi.fn();

    holder.beginSession({
      pointerId: 1,
      startClient: { clientX: 0, clientY: 0 },
      captureTarget: createCaptureTarget(),
      onUp,
    });

    holder.dispose();

    windowStub.dispatchPointerEvent("pointerup", {
      pointerId: 1,
      clientX: 8,
      clientY: 0,
    });
    expect(onUp).not.toHaveBeenCalled();
  });

  it("forwards coalesced move coordinates after the drag threshold", () => {
    const holder = createWindowPointerSessionHolder();
    const onMoveCoalesced = vi.fn();
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });

    holder.beginSession({
      pointerId: 1,
      startClient: { clientX: 0, clientY: 0 },
      captureTarget: createCaptureTarget(),
      onMoveCoalesced,
    });

    windowStub.dispatchPointerEvent("pointermove", {
      pointerId: 1,
      clientX: 12,
      clientY: 0,
    });
    rafCallbacks.forEach((cb) => cb(0));

    expect(onMoveCoalesced).toHaveBeenCalledTimes(1);
    expect(onMoveCoalesced).toHaveBeenCalledWith({ clientX: 12, clientY: 0 });
  });
});
