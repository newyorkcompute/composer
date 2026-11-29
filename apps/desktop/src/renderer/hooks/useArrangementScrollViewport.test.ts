// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useArrangementScrollViewport } from "./useArrangementScrollViewport";

function flushRaf(): Promise<void> {
  return act(async () => {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  });
}

function mountScrollTree(): {
  contentRef: { current: HTMLDivElement | null };
  scrollParent: HTMLDivElement;
} {
  const scrollParent = document.createElement("div");
  scrollParent.className = "editor-clip-scroll";
  Object.defineProperty(scrollParent, "clientWidth", {
    configurable: true,
    value: 240,
  });
  Object.defineProperty(scrollParent, "clientHeight", {
    configurable: true,
    value: 120,
  });
  scrollParent.scrollLeft = 0;
  scrollParent.scrollTop = 0;

  const content = document.createElement("div");
  scrollParent.appendChild(content);
  document.body.appendChild(scrollParent);

  return { contentRef: { current: content }, scrollParent };
}

describe("useArrangementScrollViewport", () => {
  it("initializes with zero metrics without throwing", () => {
    const contentRef = { current: null as HTMLDivElement | null };

    const { result } = renderHook(() =>
      useArrangementScrollViewport(contentRef, ".editor-clip-scroll", {
        trackRowHeight: 28,
        pixelsPerBeat: 12,
        trackCount: 8,
        maxBeat: 32,
      }),
    );

    expect(result.current.metrics.clientWidth).toBe(0);
    expect(result.current.metrics.clientHeight).toBe(0);
    expect(result.current.trackIndexRange.startIndex).toBe(0);
  });

  it("updates beatRange when the scroll parent scrolls horizontally", async () => {
    const { contentRef, scrollParent } = mountScrollTree();

    const { result } = renderHook(() =>
      useArrangementScrollViewport(contentRef, ".editor-clip-scroll", {
        trackRowHeight: 28,
        pixelsPerBeat: 12,
        trackCount: 8,
        maxBeat: 64,
      }),
    );

    await flushRaf();

    const initialStart = result.current.beatRange.startBeat;

    act(() => {
      scrollParent.scrollLeft = 96;
      scrollParent.dispatchEvent(new Event("scroll"));
    });
    await flushRaf();

    expect(result.current.metrics.scrollLeft).toBe(96);
    expect(result.current.beatRange.startBeat).toBeGreaterThan(initialStart);
  });

  it("updates trackIndexRange when the scroll parent scrolls vertically", async () => {
    const { contentRef, scrollParent } = mountScrollTree();

    const { result } = renderHook(() =>
      useArrangementScrollViewport(contentRef, ".editor-clip-scroll", {
        trackRowHeight: 28,
        pixelsPerBeat: 12,
        trackCount: 12,
        maxBeat: 64,
      }),
    );

    await flushRaf();

    const initialEndIndex = result.current.trackIndexRange.endIndex;

    act(() => {
      scrollParent.scrollTop = 84;
      scrollParent.dispatchEvent(new Event("scroll"));
    });
    await flushRaf();

    expect(result.current.metrics.scrollTop).toBe(84);
    expect(result.current.trackIndexRange.endIndex).toBeGreaterThan(
      initialEndIndex,
    );
  });
});