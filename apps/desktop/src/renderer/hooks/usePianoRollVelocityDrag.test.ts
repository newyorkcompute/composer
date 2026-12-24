// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { describe, expect, it, vi } from "vitest";
import type { MidiClip } from "@composer/song";
import { usePianoRollVelocityDrag } from "./usePianoRollVelocityDrag";

const clip: MidiClip = {
  id: "clip-1",
  trackId: "track-1",
  name: "Lead",
  startBeat: 0,
  durationBeats: 4,
  locked: false,
  notes: [
    { id: "a", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 90 },
    { id: "b", pitch: 62, startBeat: 1, durationBeats: 1, velocity: 50 },
  ],
};

function setup(selected: string[], isNotesEditable = true) {
  const callbacks = {
    setVelocityDelta: vi.fn(),
    commitVelocityDelta: vi.fn(),
    handleNoteSelection: vi.fn(),
  };
  const { result } = renderHook(() =>
    usePianoRollVelocityDrag({
      selectedClip: clip,
      isNotesEditable,
      notes: clip.notes,
      selectedNoteIdSet: new Set(selected),
      pixelsPerBeat: 24,
      ...callbacks,
    }),
  );
  const press = (clientX: number, init: Partial<ReactPointerEvent> = {}) => {
    const lane = document.createElement("div");
    lane.setPointerCapture = vi.fn();
    act(() =>
      result.current({
        button: 0,
        shiftKey: false,
        metaKey: false,
        ctrlKey: false,
        pointerId: 1,
        clientX,
        clientY: 30,
        currentTarget: lane,
        preventDefault: vi.fn(),
        ...init,
      } as unknown as ReactPointerEvent<HTMLDivElement>),
    );
  };
  return { ...callbacks, press };
}

function pointer(type: string, clientX: number, clientY: number) {
  act(() => {
    window.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX, clientY }));
  });
}

describe("usePianoRollVelocityDrag", () => {
  it("commits once when a drag on a selected note ends", () => {
    const { press, commitVelocityDelta, handleNoteSelection } = setup(["a", "b"]);
    press(24);
    pointer("pointermove", 24, 25);
    pointer("pointermove", 24, 20);
    pointer("pointerup", 24, 20);

    expect(handleNoteSelection).not.toHaveBeenCalled();
    expect(commitVelocityDelta).toHaveBeenCalledTimes(1);
    expect(commitVelocityDelta.mock.calls[0]![0]).toBeGreaterThan(0);
  });

  it("selects an unselected note before changing it", () => {
    const { press, handleNoteSelection } = setup(["a"]);
    press(24);
    expect(handleNoteSelection).toHaveBeenCalledWith("b", false);
  });

  it("narrows a group to one note on a click without a drag", () => {
    const { press, commitVelocityDelta, handleNoteSelection } = setup(["a", "b"]);
    press(0);
    pointer("pointerup", 0, 30);
    expect(handleNoteSelection).toHaveBeenCalledWith("a", false);
    expect(commitVelocityDelta).not.toHaveBeenCalled();
  });

  it("drops the edit when the drag is cancelled", () => {
    const { press, commitVelocityDelta, setVelocityDelta } = setup(["a"]);
    press(0);
    pointer("pointermove", 0, 10);
    pointer("pointercancel", 0, 10);
    expect(setVelocityDelta).toHaveBeenLastCalledWith(null);
    expect(commitVelocityDelta).not.toHaveBeenCalled();
  });

  it("only selects in a locked clip", () => {
    const { press, commitVelocityDelta, handleNoteSelection } = setup([], false);
    press(0);
    pointer("pointermove", 0, 10);
    pointer("pointerup", 0, 10);
    expect(handleNoteSelection).toHaveBeenCalledWith("a", false);
    expect(commitVelocityDelta).not.toHaveBeenCalled();
  });
});
