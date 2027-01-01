// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CYCLE_LANE_HEIGHT_PX } from "@/lib/editor/cycle-range-edit";
import type { CycleBeatRange, CycleRangeContext } from "@/lib/editor/cycle-range-edit";
import { useTimelineRulerDrag } from "./useTimelineRulerDrag";
import { flushRaf } from "../../test/flush-raf";

const rangeContext: CycleRangeContext = {
  beatsPerBar: 4,
  projectEndBeat: 64,
  snapMode: "off",
};

const cycleRange: CycleBeatRange = { startBeat: 8, endBeat: 16 };

function createHookOptions(
  rulerRef: { current: HTMLDivElement | null },
  options?: {
    cycleRange?: CycleBeatRange | null;
    snapMode?: CycleRangeContext["snapMode"];
    pixelsPerBeat?: number;
  },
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
      pixelsPerBeat: options?.pixelsPerBeat ?? 10,
      maxBeat: 64,
      beatsPerBar: 4,
      rangeContext: { ...rangeContext, snapMode: options?.snapMode ?? rangeContext.snapMode },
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

  describe("with the grid set to beats, 10 pixels a beat", () => {
    const y = 50 + CYCLE_LANE_HEIGHT_PX + 4;

    function pressRuler(clientX: number, held: { metaKey?: boolean } = {}) {
      const ruler = document.createElement("div");
      ruler.getBoundingClientRect = () =>
        ({ left: 100, top: 50, width: 400, height: 40 }) as DOMRect;
      const { result, seek } = createHookOptions({ current: ruler }, { snapMode: "beat" });
      act(() => {
        result.current.handlePointerDown({
          ...rulerPointerEvent(ruler, "down", clientX, y),
          ...held,
        });
      });
      const drag = async (toX: number) => {
        act(() => result.current.handlePointerMove(rulerPointerEvent(ruler, "move", toX, y)));
        await flushRaf();
      };
      const release = (atX: number, heldThen: { metaKey?: boolean } = {}) =>
        act(() =>
          result.current.handlePointerUp({
            ...rulerPointerEvent(ruler, "up", atX, y),
            ...heldThen,
          }),
        );
      return { seek, drag, release };
    }

    it("puts the playhead on the nearest grid line, and keeps it on the grid while dragged", async () => {
      const { seek, drag } = pressRuler(147);
      expect(seek.mock.calls).toEqual([[5]]);
      await drag(162);
      expect(seek.mock.calls).toEqual([[5], [6]]);
    });

    it("does not seek again until the pointer reaches another grid line", async () => {
      const { seek, drag } = pressRuler(147);
      await drag(152);
      expect(seek).toHaveBeenCalledTimes(1);
    });

    it("ignores the grid while Cmd is held", () => {
      expect(pressRuler(147, { metaKey: true }).seek.mock.calls).toEqual([[4.7]]);
    });

    it("goes by whether Cmd is held when the pointer is released", () => {
      const letGo = pressRuler(147, { metaKey: true });
      letGo.release(147);
      expect(letGo.seek.mock.calls).toEqual([[4.7], [5]]);

      const pressed = pressRuler(147);
      pressed.release(147, { metaKey: true });
      expect(pressed.seek.mock.calls).toEqual([[5], [4.7]]);
    });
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

  describe("with a cycle of two bars from bar 1, 40 pixels a beat", () => {
    const twoBars: CycleBeatRange = { startBeat: 0, endBeat: 8 };

    function dragEdge(edge: "start" | "end", fromX: number, toX: number) {
      const ruler = document.createElement("div");
      ruler.getBoundingClientRect = () =>
        ({ left: 100, top: 50, width: 4000, height: 40 }) as DOMRect;
      const { result, setCycleRange } = createHookOptions(
        { current: ruler },
        { cycleRange: twoBars, snapMode: "1/16", pixelsPerBeat: 40 },
      );
      act(() => {
        result.current.beginCycleDrag(
          cycleBandPointerEvent(document.createElement("div"), fromX, 58),
          edge,
        );
      });
      dispatchWindowPointer("pointermove", toX, 58);
      dispatchWindowPointer("pointerup", toX, 58);
      return setCycleRange;
    }

    it("keeps an edge where it is when it is only clicked, wherever it is grabbed", () => {
      expect(dragEdge("start", 108, 108)).not.toHaveBeenCalled();
      expect(dragEdge("end", 412, 412)).not.toHaveBeenCalled();
    });

    it("keeps an edge on its bar line when it is nudged", () => {
      expect(dragEdge("start", 104, 112)).not.toHaveBeenCalled();
      expect(dragEdge("end", 416, 408)).not.toHaveBeenCalled();
    });

    it("moves an edge by as much as the pointer moved", () => {
      expect(dragEdge("start", 108, 128)).toHaveBeenCalledWith({ startBeat: 0.5, endBeat: 8 });
      expect(dragEdge("end", 412, 392)).toHaveBeenCalledWith({ startBeat: 0, endBeat: 7.5 });
    });
  });

  it("starts and ends a drawn cycle on the bar lines that it was drawn near", () => {
    const ruler = document.createElement("div");
    ruler.getBoundingClientRect = () =>
      ({ left: 100, top: 50, width: 4000, height: 40 }) as DOMRect;
    const { result, setCycleRange } = createHookOptions(
      { current: ruler },
      { cycleRange: null, snapMode: "1/16", pixelsPerBeat: 40 },
    );

    act(() => {
      result.current.handlePointerDown(rulerPointerEvent(ruler, "down", 109, 58));
    });
    dispatchWindowPointer("pointermove", 413, 58);
    dispatchWindowPointer("pointerup", 413, 58);

    expect(setCycleRange).toHaveBeenCalledWith({ startBeat: 0, endBeat: 8 });
  });
});