// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CYCLE_LANE_HEIGHT_PX } from "@/lib/editor/cycle-range-edit";
import type { CycleBeatRange, CycleRangeContext } from "@/lib/editor/cycle-range-edit";
import { useTimelineRulerDrag } from "./useTimelineRulerDrag";

const rangeContext: CycleRangeContext = {
  beatsPerBar: 4,
  projectEndBeat: 64,
  snapMode: "off",
};

const cycleRange: CycleBeatRange = { startBeat: 8, endBeat: 16 };

function flushRaf(): Promise<void> {
  return act(async () => {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  });
}

function createHookOptions(rulerRef: { current: HTMLDivElement | null }) {
  const seek = vi.fn();
  const setCycleRange = vi.fn();
  const setCycleEnabled = vi.fn();
  const toggleCycle = vi.fn();

  const { result } = renderHook(() =>
    useTimelineRulerDrag({
      rulerRef,
      pixelsPerBeat: 10,
      maxBeat: 64,
      beatsPerBar: 4,
      rangeContext,
      cycleRange,
      setCycleRange,
      setCycleEnabled,
      toggleCycle,
      seek,
      snapMode: "beat",
    }),
  );

  return { result, seek, setCycleRange, setCycleEnabled, toggleCycle };
}

function rulerPointerEvent(
  target: HTMLDivElement,
  type: "down" | "move" | "up",
  clientX: number,
  clientY: number,
  button = 0,
): React.PointerEvent<HTMLDivElement> {
  return {
    button,
    pointerId: 1,
    clientX,
    clientY,
    target,
    currentTarget: target,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as React.PointerEvent<HTMLDivElement>;
}

describe("useTimelineRulerDrag", () => {
  it("seeks on pointer down below the cycle lane", () => {
    const ruler = document.createElement("div");
    ruler.getBoundingClientRect = () =>
      ({ left: 100, top: 50, width: 400, height: 40 }) as DOMRect;
    const rulerRef = { current: ruler };
    const { result, seek } = createHookOptions(rulerRef);

    act(() => {
      result.current.handlePointerDown(
        rulerPointerEvent(ruler, "down", 150, 50 + CYCLE_LANE_HEIGHT_PX + 4),
      );
    });

    expect(seek).toHaveBeenCalledWith(5);
    expect(result.current.isScrubbing).toBe(true);
  });

  it("updates seek while scrubbing on pointer move and flush", async () => {
    const ruler = document.createElement("div");
    ruler.getBoundingClientRect = () =>
      ({ left: 100, top: 50, width: 400, height: 40 }) as DOMRect;
    const rulerRef = { current: ruler };
    const { result, seek } = createHookOptions(rulerRef);

    act(() => {
      result.current.handlePointerDown(
        rulerPointerEvent(ruler, "down", 150, 50 + CYCLE_LANE_HEIGHT_PX + 4),
      );
    });
    seek.mockClear();

    act(() => {
      result.current.handlePointerMove(
        rulerPointerEvent(ruler, "move", 200, 50 + CYCLE_LANE_HEIGHT_PX + 4),
      );
    });
    await flushRaf();

    expect(seek).toHaveBeenCalledWith(10);

    act(() => {
      result.current.handlePointerUp(
        rulerPointerEvent(ruler, "up", 220, 50 + CYCLE_LANE_HEIGHT_PX + 4),
      );
    });

    expect(seek).toHaveBeenCalledWith(12);
    expect(result.current.isScrubbing).toBe(false);
  });

  it("ignores non-primary-button pointer down", () => {
    const ruler = document.createElement("div");
    ruler.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 400, height: 40 }) as DOMRect;
    const rulerRef = { current: ruler };
    const { result, seek } = createHookOptions(rulerRef);

    act(() => {
      result.current.handlePointerDown(
        rulerPointerEvent(ruler, "down", 120, CYCLE_LANE_HEIGHT_PX + 8, 2),
      );
    });

    expect(seek).not.toHaveBeenCalled();
    expect(result.current.isScrubbing).toBe(false);
  });

  it("does not seek when rulerRef is unset", () => {
    const surface = document.createElement("div");
    surface.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 400, height: 40 }) as DOMRect;
    const rulerRef = { current: null as HTMLDivElement | null };
    const { result, seek } = createHookOptions(rulerRef);

    act(() => {
      result.current.handlePointerDown(
        rulerPointerEvent(surface, "down", 120, CYCLE_LANE_HEIGHT_PX + 8),
      );
    });

    expect(seek).not.toHaveBeenCalled();
  });
});