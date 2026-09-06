// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useAutomationPointDrag } from "./useAutomationPointDrag";
import { createMidiTrackFixture } from "@/components/editor/track-list/track-insert-test-fixtures";
import { upsertAutomationPoint } from "@composer/desktop/shared/track-automation";

function mockLaneRect(element: HTMLElement) {
  element.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      width: 400,
      height: 48,
      right: 400,
      bottom: 48,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
}

describe("useAutomationPointDrag", () => {
  it("dispatches one move on pointer up and skips no-op drags", () => {
    const dispatch = vi.fn();
    let track = createMidiTrackFixture();
    const upserted = upsertAutomationPoint({
      automation: track.automation,
      target: "track.volume",
      point: { id: "p1", beat: 2, value: 1 },
      projectEndBeat: 16,
    });
    track = { ...track, automation: upserted.automation };

    const laneRef = { current: document.createElement("div") };
    mockLaneRect(laneRef.current);

    const { result } = renderHook(() =>
      useAutomationPointDrag({
        track,
        target: "track.volume",
        dispatch,
        pixelsPerBeat: 20,
        snapMode: "quarter-beat",
        beatsPerBar: 4,
        maxBeat: 16,
        laneRef,
      }),
    );

    const button = document.createElement("button");
    button.setPointerCapture = vi.fn();
    button.releasePointerCapture = vi.fn();
    button.hasPointerCapture = vi.fn(() => true);

    act(() => {
      result.current.beginDrag(
        {
          pointerId: 1,
          clientX: 100,
          clientY: 24,
          stopPropagation: vi.fn(),
          preventDefault: vi.fn(),
          currentTarget: button,
        } as unknown as React.PointerEvent<HTMLElement>,
        "p1",
        2,
        1,
      );
    });

    act(() => {
      result.current.handlePointerMove({
        pointerId: 1,
        clientX: 140,
        clientY: 12,
      } as unknown as React.PointerEvent<HTMLElement>);
    });

    expect(dispatch).not.toHaveBeenCalled();

    act(() => {
      result.current.handlePointerUp({
        pointerId: 1,
        currentTarget: button,
      } as unknown as React.PointerEvent<HTMLElement>);
    });

    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0]?.[0]).toMatchObject({
      type: "MOVE_TRACK_AUTOMATION_POINT",
      pointId: "p1",
      beat: 7,
    });
    expect(button.releasePointerCapture).toHaveBeenCalledWith(1);
  });

  it("cancels drag on Escape and pointercancel without dispatching", () => {
    const dispatch = vi.fn();
    const track = createMidiTrackFixture();
    const laneRef = { current: document.createElement("div") };
    mockLaneRect(laneRef.current);

    const { result } = renderHook(() =>
      useAutomationPointDrag({
        track,
        target: "track.volume",
        dispatch,
        pixelsPerBeat: 20,
        snapMode: "off",
        beatsPerBar: 4,
        maxBeat: 16,
        laneRef,
      }),
    );

    const button = document.createElement("button");
    button.setPointerCapture = vi.fn();
    button.releasePointerCapture = vi.fn();
    button.hasPointerCapture = vi.fn(() => true);

    act(() => {
      result.current.beginDrag(
        {
          pointerId: 2,
          clientX: 40,
          clientY: 20,
          stopPropagation: vi.fn(),
          preventDefault: vi.fn(),
          currentTarget: button,
        } as unknown as React.PointerEvent<HTMLElement>,
        "p1",
        2,
        1,
      );
    });

    act(() => {
      result.current.handleKeyDown({
        key: "Escape",
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      } as unknown as React.KeyboardEvent<HTMLElement>);
    });

    act(() => {
      result.current.handlePointerUp({ pointerId: 2, currentTarget: button } as unknown as React.PointerEvent<HTMLElement>);
    });

    expect(dispatch).not.toHaveBeenCalled();
    expect(result.current.draft).toBeNull();

    act(() => {
      result.current.beginDrag(
        {
          pointerId: 3,
          clientX: 40,
          clientY: 20,
          stopPropagation: vi.fn(),
          preventDefault: vi.fn(),
          currentTarget: button,
        } as unknown as React.PointerEvent<HTMLElement>,
        "p1",
        2,
        1,
      );
    });

    act(() => {
      result.current.handlePointerCancel({
        pointerId: 3,
        currentTarget: button,
      } as unknown as React.PointerEvent<HTMLElement>);
    });

    expect(dispatch).not.toHaveBeenCalled();
    expect(result.current.draft).toBeNull();
  });
});
