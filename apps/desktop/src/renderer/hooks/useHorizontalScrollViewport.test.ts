// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useHorizontalScrollViewport } from "./useHorizontalScrollViewport";

function flushRaf(): Promise<void> {
  return act(async () => {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  });
}

describe("useHorizontalScrollViewport", () => {
  it("keeps zero metrics before a scroll element is available", () => {
    const scrollRef = { current: null as HTMLDivElement | null };

    const { result } = renderHook(() => useHorizontalScrollViewport({ scrollRef }));

    expect(result.current.scrollLeft).toBe(0);
    expect(result.current.viewportWidth).toBe(0);
  });

  it("reads scrollLeft and viewport width from scrollRef", async () => {
    const scrollEl = document.createElement("div");
    Object.defineProperty(scrollEl, "clientWidth", {
      configurable: true,
      value: 300,
    });
    scrollEl.scrollLeft = 48;
    const scrollRef = { current: scrollEl };

    const { result } = renderHook(() => useHorizontalScrollViewport({ scrollRef }));

    await flushRaf();

    expect(result.current.scrollLeft).toBe(48);
    expect(result.current.viewportWidth).toBe(300);
  });

  it("updates scrollLeft after a scroll event", async () => {
    const scrollEl = document.createElement("div");
    Object.defineProperty(scrollEl, "clientWidth", {
      configurable: true,
      value: 300,
    });
    scrollEl.scrollLeft = 0;
    document.body.appendChild(scrollEl);
    const scrollRef = { current: scrollEl };

    const { result } = renderHook(() => useHorizontalScrollViewport({ scrollRef }));

    await flushRaf();

    act(() => {
      scrollEl.scrollLeft = 120;
      scrollEl.dispatchEvent(new Event("scroll"));
    });
    await flushRaf();

    expect(result.current.scrollLeft).toBe(120);
    scrollEl.remove();
  });
});