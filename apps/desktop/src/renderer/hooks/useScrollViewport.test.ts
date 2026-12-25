// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useScrollViewport } from "./useScrollViewport";

function flushRaf(): Promise<void> {
  return act(async () => {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  });
}

describe("useScrollViewport", () => {
  it("reads the position and size from scrollRef", async () => {
    const scrollEl = document.createElement("div");
    Object.defineProperty(scrollEl, "clientWidth", {
      configurable: true,
      value: 300,
    });
    Object.defineProperty(scrollEl, "clientHeight", {
      configurable: true,
      value: 180,
    });
    scrollEl.scrollLeft = 48;
    scrollEl.scrollTop = 36;
    const scrollRef = { current: scrollEl };

    const { result } = renderHook(() => useScrollViewport({ scrollRef }));

    await flushRaf();

    expect(result.current).toEqual({
      scrollLeft: 48,
      scrollTop: 36,
      viewportWidth: 300,
      viewportHeight: 180,
    });
  });

  it("updates the position after a scroll event", async () => {
    const scrollEl = document.createElement("div");
    Object.defineProperty(scrollEl, "clientWidth", {
      configurable: true,
      value: 300,
    });
    scrollEl.scrollLeft = 0;
    document.body.appendChild(scrollEl);
    const scrollRef = { current: scrollEl };

    const { result } = renderHook(() => useScrollViewport({ scrollRef }));

    await flushRaf();

    act(() => {
      scrollEl.scrollLeft = 120;
      scrollEl.scrollTop = 72;
      scrollEl.dispatchEvent(new Event("scroll"));
    });
    await flushRaf();

    expect(result.current).toMatchObject({ scrollLeft: 120, scrollTop: 72 });
    scrollEl.remove();
  });
});