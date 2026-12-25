// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEdgeAutoScroll, edgePush } from "./edge-auto-scroll";

describe("edgePush", () => {
  it("grows toward and past the ends, and is zero in between", () => {
    expect(edgePush(250, 100, 500)).toBe(0);
    expect(edgePush(116, 100, 500)).toBe(-0.5);
    expect(edgePush(484, 100, 500)).toBe(0.5);
    expect(edgePush(900, 100, 500)).toBe(1);
  });
});

describe("createEdgeAutoScroll", () => {
  let element: HTMLElement;
  const onScroll = vi.fn();
  const at = (clientX: number) => ({ clientX, clientY: 50 });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    onScroll.mockClear();
    element = document.createElement("div");
    element.getBoundingClientRect = () =>
      ({ left: 0, right: 400, top: 0, bottom: 200 }) as DOMRect;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("scrolls while the pointer stays at the edge, and stops when it leaves", () => {
    const scroll = createEdgeAutoScroll(element, { vertical: false, onScroll });
    scroll.update(at(200));
    scroll.update(at(400));
    vi.advanceTimersByTime(200);
    const reached = element.scrollLeft;
    expect(reached).toBeGreaterThan(50);
    expect(onScroll).toHaveBeenCalled();
    scroll.update(at(200));
    vi.advanceTimersByTime(200);
    expect(element.scrollLeft).toBe(reached);
  });

  it("does not scroll for a drag that starts at the edge until it has left it", () => {
    const scroll = createEdgeAutoScroll(element, { vertical: false, onScroll });
    scroll.update(at(395));
    vi.advanceTimersByTime(200);
    expect(element.scrollLeft).toBe(0);
    scroll.update(at(200));
    scroll.update(at(395));
    vi.advanceTimersByTime(200);
    expect(element.scrollLeft).toBeGreaterThan(0);
    scroll.stop();
  });
});
