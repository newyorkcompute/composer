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

function createHookOptions(
  rulerRef: { current: HTMLDivElement | null },
  options?: { cycleRange?: CycleBeatRange | null },
) {
  const seek = vi.fn();
  const setCycleRange = vi.fn();
  const setCycleEnabled = vi.fn();
  const toggleCycle = vi.fn();
  const activeCycleRange =
    options && "cycleRange" in options ? options.cycleRange : cycleRange;

  const { result } = renderHook(() =>
    useTimelineRulerDrag({
      rulerRef,
      pixelsPerBeat: 10,
      maxBeat: 64,
      beatsPerBar: 4,
      rangeContext,
      cycleRange: activeCycleRange ?? null,
      setCycleRange,
      setCycleEnabled,
      toggleCycle,
      seek,
      snapMode: "beat",
    }),
  );

  return { result, seek, setCycleRange, setCycleEnabled, toggleCycle };
}

function dispatchWindowPointer(
  type: "pointermove" | "pointerup",
  clientX: number,
  clientY: number,
  pointerId = 1,
): void {
  act(() => {
    window.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        clientX,
        clientY,
        pointerId,
      }),
    );
  });
}

function cycleBandPointerEvent(
  band: HTMLElement,
  clientX: number,
  clientY: number,
): React.PointerEvent<HTMLElement> {
  const inner = document.createElement("span");
  band.appendChild(inner);
  return {
    button: 0,
    pointerId: 1,
    clientX,
    clientY,
    target: inner,
    currentTarget: band,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as React.PointerEvent<HTMLElement>;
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

  it("commits a new cycle range after drawing in the cycle lane", () => {
    const ruler = document.createElement("div");
    ruler.getBoundingClientRect = () =>
      ({ left: 100, top: 50, width: 400, height: 40 }) as DOMRect;
    const rulerRef = { current: ruler };
    const { result, setCycleRange, setCycleEnabled } = createHookOptions(rulerRef);
    const laneY = 50 + CYCLE_LANE_HEIGHT_PX - 2;

    act(() => {
      result.current.handlePointerDown(rulerPointerEvent(ruler, "down", 150, laneY));
    });
    dispatchWindowPointer("pointermove", 220, laneY);
    dispatchWindowPointer("pointerup", 250, laneY);

    expect(setCycleRange).toHaveBeenCalledTimes(1);
    const nextRange = setCycleRange.mock.calls[0][0] as CycleBeatRange;
    expect(nextRange).not.toEqual(cycleRange);
    expect(setCycleEnabled).toHaveBeenCalledWith(true);
  });

  it("updates the cycle range when dragging the cycle body and suppresses the follow-up click", () => {
    const ruler = document.createElement("div");
    ruler.getBoundingClientRect = () =>
      ({ left: 100, top: 50, width: 400, height: 40 }) as DOMRect;
    const rulerRef = { current: ruler };
    const { result, setCycleRange, toggleCycle } = createHookOptions(rulerRef);
    const band = document.createElement("div");
    band.className = "editor-cycle-band";
    const bodyY = 58;

    act(() => {
      result.current.beginCycleDrag(cycleBandPointerEvent(band, 150, bodyY), "move");
    });
    dispatchWindowPointer("pointermove", 250, bodyY);
    dispatchWindowPointer("pointerup", 250, bodyY);

    expect(setCycleRange).toHaveBeenCalledTimes(1);
    const movedRange = setCycleRange.mock.calls[0][0] as CycleBeatRange;
    expect(movedRange.startBeat).not.toBe(cycleRange.startBeat);
    expect(movedRange.endBeat).not.toBe(cycleRange.endBeat);

    setCycleRange.mockClear();
    act(() => {
      result.current.handleCycleBodyClick({
        stopPropagation: vi.fn(),
        detail: 1,
      } as unknown as React.MouseEvent<HTMLButtonElement>);
    });

    expect(toggleCycle).not.toHaveBeenCalled();
    expect(setCycleRange).not.toHaveBeenCalled();
  });

  it("nudges the cycle range on arrow-key presses and ignores keys without a cycle", () => {
    const ruler = document.createElement("div");
    ruler.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 400, height: 40 }) as DOMRect;
    const rulerRef = { current: ruler };
    const { result, setCycleRange } = createHookOptions(rulerRef);

    act(() => {
      result.current.handleCycleHandleKeyDown(
        {
          key: "ArrowRight",
          preventDefault: vi.fn(),
          stopPropagation: vi.fn(),
        } as unknown as React.KeyboardEvent<HTMLElement>,
        "move",
      );
    });

    expect(setCycleRange).toHaveBeenCalledWith({
      startBeat: cycleRange.startBeat + 1,
      endBeat: cycleRange.endBeat + 1,
    });

    const withoutCycle = createHookOptions(rulerRef, { cycleRange: null });
    withoutCycle.setCycleRange.mockClear();

    act(() => {
      withoutCycle.result.current.handleCycleHandleKeyDown(
        {
          key: "ArrowLeft",
          preventDefault: vi.fn(),
          stopPropagation: vi.fn(),
        } as unknown as React.KeyboardEvent<HTMLElement>,
        "move",
      );
    });

    expect(withoutCycle.setCycleRange).not.toHaveBeenCalled();
  });

  it("leaves the cycle range unchanged on a plain click in the cycle lane", () => {
    const ruler = document.createElement("div");
    ruler.getBoundingClientRect = () =>
      ({ left: 100, top: 50, width: 400, height: 40 }) as DOMRect;
    const rulerRef = { current: ruler };
    const { result, setCycleRange, setCycleEnabled } = createHookOptions(rulerRef);
    const laneY = 50 + CYCLE_LANE_HEIGHT_PX - 2;

    act(() => {
      result.current.handlePointerDown(rulerPointerEvent(ruler, "down", 150, laneY));
    });
    dispatchWindowPointer("pointerup", 150, laneY);

    expect(setCycleRange).not.toHaveBeenCalled();
    expect(setCycleEnabled).not.toHaveBeenCalled();
  });
});