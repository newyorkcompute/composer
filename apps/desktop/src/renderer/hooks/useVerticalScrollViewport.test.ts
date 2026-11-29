// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useVerticalScrollViewport } from "./useVerticalScrollViewport";

function flushRaf(): Promise<void> {
  return act(async () => {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  });
}

describe("useVerticalScrollViewport", () => {
  it("keeps zero metrics before a scroll element is available", () => {
    const scrollRef = { current: null as HTMLDivElement | null };

    const { result } = renderHook(() => useVerticalScrollViewport({ scrollRef }));

    expect(result.current.scrollTop).toBe(0);
    expect(result.current.viewportHeight).toBe(0);
  });

  it("reads scrollTop and viewport height from scrollRef", async () => {
    const scrollEl = document.createElement("div");
    Object.defineProperty(scrollEl, "clientHeight", {
      configurable: true,
      value: 180,
    });
    scrollEl.scrollTop = 36;
    const scrollRef = { current: scrollEl };

    const { result } = renderHook(() => useVerticalScrollViewport({ scrollRef }));

    await flushRaf();

    expect(result.current.scrollTop).toBe(36);
    expect(result.current.viewportHeight).toBe(180);
  });

  it("updates scrollTop after a scroll event", async () => {
    const scrollEl = document.createElement("div");
    Object.defineProperty(scrollEl, "clientHeight", {
      configurable: true,
      value: 180,
    });
    scrollEl.scrollTop = 0;
    document.body.appendChild(scrollEl);
    const scrollRef = { current: scrollEl };

    const { result } = renderHook(() => useVerticalScrollViewport({ scrollRef }));

    await flushRaf();

    act(() => {
      scrollEl.scrollTop = 72;
      scrollEl.dispatchEvent(new Event("scroll"));
    });
    await flushRaf();

    expect(result.current.scrollTop).toBe(72);
    scrollEl.remove();
  });
});