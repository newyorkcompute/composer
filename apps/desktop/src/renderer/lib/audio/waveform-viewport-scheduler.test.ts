import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type MockWindowListener = (event: Event) => void;

function createMockWindow() {
  const listeners = new Map<string, Set<MockWindowListener>>();

  const listenerKey = (type: string, capture?: boolean | AddEventListenerOptions) =>
    `${type}:${capture === true ? "capture" : "bubble"}`;

  return {
    addEventListener(
      type: string,
      listener: MockWindowListener,
      options?: boolean | AddEventListenerOptions,
    ) {
      const capture = options === true || (typeof options === "object" && options.capture === true);
      const key = listenerKey(type, capture);
      if (!listeners.has(key)) listeners.set(key, new Set());
      listeners.get(key)!.add(listener);
    },
    removeEventListener(
      type: string,
      listener: MockWindowListener,
      options?: boolean | AddEventListenerOptions,
    ) {
      const capture = options === true || (typeof options === "object" && options.capture === true);
      listeners.get(listenerKey(type, capture))?.delete(listener);
    },
    dispatchEvent(event: Event) {
      for (const listener of listeners.get(listenerKey(event.type, true)) ?? []) {
        listener(event);
      }
      for (const listener of listeners.get(listenerKey(event.type, false)) ?? []) {
        listener(event);
      }
      return true;
    },
  };
}

function createZoomPreviewTarget(descendant = false): EventTarget {
  const zoomPreview = {
    closest(selector: string) {
      return selector === '[data-zoom-preview="true"]' ? zoomPreview : null;
    },
  };
  if (!descendant) return zoomPreview as unknown as EventTarget;
  return {
    closest(selector: string) {
      return selector === '[data-zoom-preview="true"]' ? zoomPreview : null;
    },
  } as unknown as EventTarget;
}

describe("subscribeWaveformViewport", () => {
  const unsubscribes: Array<() => void> = [];
  let rafCallbacks: FrameRequestCallback[] = [];
  let subscribeWaveformViewport: typeof import("./waveform-viewport-scheduler").subscribeWaveformViewport;

  beforeEach(async () => {
    vi.resetModules();
    rafCallbacks = [];
    vi.stubGlobal("window", createMockWindow());
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => {
      rafCallbacks[id - 1] = () => {};
    });
    ({ subscribeWaveformViewport } = await import("./waveform-viewport-scheduler"));
  });

  afterEach(() => {
    while (unsubscribes.length > 0) {
      unsubscribes.pop()?.();
    }
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function subscribe(listener: () => void): void {
    unsubscribes.push(subscribeWaveformViewport(listener));
  }

  function flushRaf(): void {
    const callbacks = rafCallbacks.splice(0);
    for (const cb of callbacks) {
      cb(0);
    }
  }

  it("coalesces multiple scroll events into one flush per frame", () => {
    const listener = vi.fn();
    subscribe(listener);

    window.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("resize"));

    expect(listener).not.toHaveBeenCalled();
    expect(rafCallbacks).toHaveLength(1);

    flushRaf();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("notifies all subscribers in a single flush", () => {
    const first = vi.fn();
    const second = vi.fn();
    subscribe(first);
    subscribe(second);

    window.dispatchEvent(new Event("scroll"));
    flushRaf();

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("schedules another flush after the previous frame completes", () => {
    const listener = vi.fn();
    subscribe(listener);

    window.dispatchEvent(new Event("scroll"));
    flushRaf();
    expect(listener).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event("resize"));
    expect(rafCallbacks).toHaveLength(1);
    flushRaf();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("ignores scroll events from zoom-preview containers", () => {
    const listener = vi.fn();
    subscribe(listener);

    const scrollEvent = new Event("scroll", { bubbles: true });
    Object.defineProperty(scrollEvent, "target", { value: createZoomPreviewTarget() });
    window.dispatchEvent(scrollEvent);

    expect(listener).not.toHaveBeenCalled();
    expect(rafCallbacks).toHaveLength(0);
  });

  it("ignores scroll events from descendants of zoom-preview containers", () => {
    const listener = vi.fn();
    subscribe(listener);

    const scrollEvent = new Event("scroll", { bubbles: true });
    Object.defineProperty(scrollEvent, "target", { value: createZoomPreviewTarget(true) });
    window.dispatchEvent(scrollEvent);

    expect(listener).not.toHaveBeenCalled();
    expect(rafCallbacks).toHaveLength(0);
  });

  it("still flushes on resize inside zoom-preview containers", () => {
    const listener = vi.fn();
    subscribe(listener);

    const resizeEvent = new Event("resize", { bubbles: true });
    Object.defineProperty(resizeEvent, "target", { value: createZoomPreviewTarget() });
    window.dispatchEvent(resizeEvent);

    expect(listener).not.toHaveBeenCalled();
    expect(rafCallbacks).toHaveLength(1);

    flushRaf();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
