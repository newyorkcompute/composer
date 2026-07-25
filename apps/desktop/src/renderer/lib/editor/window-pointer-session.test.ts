import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createWindowPointerSession } from "./window-pointer-session";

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

function dispatchPointerEvent(
  type: "pointermove" | "pointerup" | "pointercancel",
  init: { pointerId: number; clientX: number; clientY: number },
) {
  windowStub.dispatchPointerEvent(type, init);
}

describe("createWindowPointerSession", () => {
  beforeEach(() => {
    windowStub = createWindowStub();
    vi.stubGlobal("window", windowStub);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("coalesces multiple moves into one rAF onMoveCoalesced after threshold", () => {
    const onMoveCoalesced = vi.fn();
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const session = createWindowPointerSession({
      pointerId: 1,
      startClient: { clientX: 0, clientY: 0 },
      captureTarget: createCaptureTarget(),
      onMoveCoalesced,
    });

    dispatchPointerEvent("pointermove", { pointerId: 1, clientX: 5, clientY: 0 });
    dispatchPointerEvent("pointermove", { pointerId: 1, clientX: 10, clientY: 0 });
    dispatchPointerEvent("pointermove", { pointerId: 1, clientX: 15, clientY: 0 });

    expect(onMoveCoalesced).not.toHaveBeenCalled();
    expect(rafCallbacks).toHaveLength(1);

    rafCallbacks[0](0);
    expect(onMoveCoalesced).toHaveBeenCalledTimes(1);
    expect(onMoveCoalesced).toHaveBeenCalledWith({ clientX: 15, clientY: 0 });

    session.dispose();
  });

  it("end/dispose removes window listeners", () => {
    const addSpy = vi.spyOn(windowStub, "addEventListener");
    const removeSpy = vi.spyOn(windowStub, "removeEventListener");
    vi.stubGlobal("requestAnimationFrame", vi.fn());
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const session = createWindowPointerSession({
      pointerId: 1,
      startClient: { clientX: 0, clientY: 0 },
      captureTarget: createCaptureTarget(),
    });

    expect(addSpy).toHaveBeenCalledWith("pointermove", expect.any(Function), undefined);
    expect(addSpy).toHaveBeenCalledWith("pointerup", expect.any(Function));
    expect(addSpy).toHaveBeenCalledWith("pointercancel", expect.any(Function));

    session.dispose();

    expect(removeSpy).toHaveBeenCalledWith("pointermove", expect.any(Function), undefined);
    expect(removeSpy).toHaveBeenCalledWith("pointerup", expect.any(Function));
    expect(removeSpy).toHaveBeenCalledWith("pointercancel", expect.any(Function));
  });

  it("dispose/cancel drops pending rAF without onMoveCoalesced", () => {
    const onMoveCoalesced = vi.fn();
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    createWindowPointerSession({
      pointerId: 1,
      startClient: { clientX: 0, clientY: 0 },
      captureTarget: createCaptureTarget(),
      onMoveCoalesced,
    });

    dispatchPointerEvent("pointermove", { pointerId: 1, clientX: 5, clientY: 0 });
    dispatchPointerEvent("pointercancel", { pointerId: 1, clientX: 5, clientY: 0 });

    rafCallbacks.forEach((cb) => cb(0));
    expect(onMoveCoalesced).not.toHaveBeenCalled();
  });

  it("does not call onMoveCoalesced until hasExceededDragThreshold", () => {
    const onMoveCoalesced = vi.fn();
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    const session = createWindowPointerSession({
      pointerId: 1,
      startClient: { clientX: 0, clientY: 0 },
      captureTarget: createCaptureTarget(),
      onMoveCoalesced,
    });

    dispatchPointerEvent("pointermove", { pointerId: 1, clientX: 2, clientY: 0 });
    rafCallbacks.forEach((cb) => cb(0));
    expect(onMoveCoalesced).not.toHaveBeenCalled();

    dispatchPointerEvent("pointermove", { pointerId: 1, clientX: 3, clientY: 0 });
    rafCallbacks.forEach((cb) => cb(0));
    expect(onMoveCoalesced).toHaveBeenCalledTimes(1);
    expect(onMoveCoalesced).toHaveBeenCalledWith({ clientX: 3, clientY: 0 });

    session.dispose();
  });

  it("does not flip didExceedThreshold from pointerup coordinates alone", () => {
    const onUp = vi.fn();
    vi.stubGlobal("requestAnimationFrame", vi.fn());
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    createWindowPointerSession({
      pointerId: 1,
      startClient: { clientX: 0, clientY: 0 },
      captureTarget: createCaptureTarget(),
      onUp,
    });

    dispatchPointerEvent("pointermove", { pointerId: 1, clientX: 2, clientY: 0 });
    dispatchPointerEvent("pointerup", { pointerId: 1, clientX: 10, clientY: 0 });

    expect(onUp).toHaveBeenCalledTimes(1);
    expect(onUp).toHaveBeenCalledWith(
      { clientX: 10, clientY: 0 },
      { didExceedThreshold: false },
    );
  });
});
