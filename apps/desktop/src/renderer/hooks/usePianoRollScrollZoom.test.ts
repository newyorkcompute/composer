// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_PIANO_PIXELS_PER_BEAT,
  MIN_PIANO_ROW_HEIGHT,
} from "@/lib/editor/piano-roll-zoom";
import { HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR } from "@/lib/editor/zoom";
import { usePianoRollScrollZoom } from "./usePianoRollScrollZoom";
import { flushRaf } from "../../test/flush-raf";

function createGridElements() {
  const gridScroll = document.createElement("div");
  const gridContent = document.createElement("div");
  const keyboardScroll = document.createElement("div");
  gridScroll.appendChild(gridContent);
  Object.defineProperty(gridScroll, "clientWidth", { value: 400, configurable: true });
  Object.defineProperty(gridScroll, "clientHeight", { value: 300, configurable: true });
  Object.defineProperty(gridScroll, "scrollLeft", { value: 0, writable: true, configurable: true });
  Object.defineProperty(gridScroll, "scrollTop", { value: 0, writable: true, configurable: true });
  Object.defineProperty(keyboardScroll, "scrollTop", { value: 0, writable: true, configurable: true });
  Object.defineProperty(gridScroll, "getBoundingClientRect", {
    value: () => ({
      left: 0,
      top: 0,
      right: 400,
      bottom: 300,
      width: 400,
      height: 300,
      x: 0,
      y: 0,
      toJSON: () => {},
    }),
    configurable: true,
  });
  const ruler = document.createElement("div");
  const velocityLane = document.createElement("div");
  document.body.append(gridScroll, keyboardScroll, ruler, velocityLane);
  return {
    rulerRef: { current: ruler },
    velocityLaneRef: { current: velocityLane },
    gridScrollRef: { current: gridScroll },
    gridContentRef: { current: gridContent },
    keyboardScrollRef: { current: keyboardScroll },
    gridScroll,
    keyboardScroll,
  };
}

describe("usePianoRollScrollZoom", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it("commits horizontal wheel zoom after preview coalescing", async () => {
    const setPixelsPerBeat = vi.fn();
    const { gridScroll, ...refs } = createGridElements();

    renderHook(() =>
      usePianoRollScrollZoom({
        ...refs,
        selectedClip: null,
        selectedSourceDuration: 4,
        viewportWidth: 400,
        pixelsPerBeat: 24,
        rowHeight: 13,
        panelHeight: 300,
        contentWidth: 400,
        rollHeight: 1200,
        setPixelsPerBeat,
        setRowHeight: vi.fn(),
        resetHorizontalZoom: vi.fn(),
        zoomHorizontal: vi.fn(),
      }),
    );

    act(() => {
      gridScroll.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: -10,
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    await flushRaf();
    expect(refs.gridContentRef.current.style.transform).toContain("scaleX");
    const scale = refs.gridContentRef.current.style.transform.match(/scaleX\((.+)\)/)?.[1];
    for (const follower of [refs.rulerRef.current, refs.velocityLaneRef.current]) {
      // jsdom rounds the number in a transform, but not in a custom property.
      expect(
        Number(follower.style.getPropertyValue(HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR)),
      ).toBeCloseTo(Number(scale), 5);
      expect(follower.style.getPropertyValue("--time-scroll-x")).toBe(
        `${-gridScroll.scrollLeft}px`,
      );
    }

    act(() => {
      vi.advanceTimersByTime(80);
    });

    expect(setPixelsPerBeat).toHaveBeenCalled();
    expect(setPixelsPerBeat.mock.calls.at(-1)?.[0]).toBeGreaterThan(24);
  });

  it("syncs keyboard scroll when the grid scrolls", () => {
    const { keyboardScroll, ...refs } = createGridElements();

    const { result } = renderHook(() =>
      usePianoRollScrollZoom({
        ...refs,
        selectedClip: null,
        selectedSourceDuration: 4,
        viewportWidth: 400,
        pixelsPerBeat: 24,
        rowHeight: 13,
        panelHeight: 300,
        contentWidth: 400,
        rollHeight: 1200,
        setPixelsPerBeat: vi.fn(),
        setRowHeight: vi.fn(),
        resetHorizontalZoom: vi.fn(),
        zoomHorizontal: vi.fn(),
      }),
    );

    act(() => {
      result.current.handleGridScroll({
        currentTarget: { scrollTop: 120 } as HTMLDivElement,
      } as React.UIEvent<HTMLDivElement>);
    });

    expect(keyboardScroll.scrollTop).toBe(120);
  });

  it("ignores alt-wheel row zoom when row height is already at the minimum", () => {
    const setRowHeight = vi.fn();
    const { gridScroll, ...refs } = createGridElements();

    renderHook(() =>
      usePianoRollScrollZoom({
        ...refs,
        selectedClip: null,
        selectedSourceDuration: 4,
        viewportWidth: 400,
        pixelsPerBeat: 24,
        rowHeight: MIN_PIANO_ROW_HEIGHT,
        panelHeight: 300,
        contentWidth: 400,
        rollHeight: 1200,
        setPixelsPerBeat: vi.fn(),
        setRowHeight,
        resetHorizontalZoom: vi.fn(),
        zoomHorizontal: vi.fn(),
      }),
    );

    act(() => {
      gridScroll.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: 10,
          altKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    expect(setRowHeight).not.toHaveBeenCalled();
  });

  it("does not change pixels per beat when horizontal zoom is already at the maximum", async () => {
    const setPixelsPerBeat = vi.fn();
    const { gridScroll, ...refs } = createGridElements();

    renderHook(() =>
      usePianoRollScrollZoom({
        ...refs,
        selectedClip: null,
        selectedSourceDuration: 4,
        viewportWidth: 400,
        pixelsPerBeat: MAX_PIANO_PIXELS_PER_BEAT,
        rowHeight: 13,
        panelHeight: 300,
        contentWidth: 400,
        rollHeight: 1200,
        setPixelsPerBeat,
        setRowHeight: vi.fn(),
        resetHorizontalZoom: vi.fn(),
        zoomHorizontal: vi.fn(),
      }),
    );

    setPixelsPerBeat.mockClear();

    act(() => {
      gridScroll.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: -10,
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    await flushRaf();
    act(() => {
      vi.advanceTimersByTime(80);
    });

    expect(setPixelsPerBeat).not.toHaveBeenCalled();
  });
});