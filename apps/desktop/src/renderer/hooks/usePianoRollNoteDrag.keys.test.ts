// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_PROJECT, type MidiClip } from "@composer/song";
import { usePianoRollNoteDrag } from "./usePianoRollNoteDrag";

const note = { id: "a", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 90 };
const clip: MidiClip = {
  id: "clip-1",
  trackId: "trk-lead",
  name: "Test",
  startBeat: 0,
  durationBeats: 8,
  locked: false,
  notes: [note],
};

const addNotes = vi.fn();
const commitClipNotes = vi.fn();

/** Presses the note and drags it 30 px, which is 1.25 beats. */
function dragNote() {
  const noteDragRef = { current: null };
  const { result } = renderHook(() =>
    usePianoRollNoteDrag({
      noteDragRef,
      suppressGridClickRef: { current: false },
      setDraggingNoteIds: vi.fn(),
      selectedClip: clip,
      isPreviewClip: false,
      isLockedClip: false,
      selectedNoteIds: ["a"],
      project: DEMO_PROJECT,
      dispatch: vi.fn(),
      pixelsPerBeat: 24,
      rowHeight: 13,
      selectedSourceBounds: { startBeat: 0, durationBeats: 8 },
      snapBeats: 1,
      addNotes,
      commitClipNotes,
      handleNoteSelection: vi.fn(),
    }),
  );
  const target = document.createElement("button");
  target.getBoundingClientRect = () => ({ left: 0, top: 0, width: 24, height: 13 }) as DOMRect;
  act(() =>
    result.current.handleNotePointerDown(
      {
        button: 0,
        pointerId: 1,
        clientX: 12,
        clientY: 4,
        metaKey: false,
        ctrlKey: false,
        currentTarget: target,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      } as unknown as React.PointerEvent<HTMLButtonElement>,
      "a",
    ),
  );
  pointer("pointermove");
  return result;
}

function pointer(type: string, held: PointerEventInit = {}) {
  act(
    () =>
      void window.dispatchEvent(
        new PointerEvent(type, { pointerId: 1, clientX: 42, clientY: 4, ...held }),
      ),
  );
}

describe("keys held while dragging a note", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("copies with Option, also when it is pressed midway", () => {
    const result = dragNote();
    expect(result.current.notesLeftInPlace).toEqual([]);
    act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Alt", altKey: true })));
    expect(result.current.notesLeftInPlace).toEqual([note]);
    pointer("pointerup", { altKey: true });
    expect(addNotes).toHaveBeenCalledWith([{ ...note, startBeat: 1 }]);
    expect(commitClipNotes).not.toHaveBeenCalled();
    expect(result.current.notesLeftInPlace).toEqual([]);
  });

  it("ignores the grid with Command", () => {
    dragNote();
    pointer("pointerup", { metaKey: true });
    expect(commitClipNotes).toHaveBeenCalledWith([{ ...note, startBeat: 1.25 }]);
  });

  it("puts the note back with Escape", () => {
    dragNote();
    act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    pointer("pointerup");
    expect(commitClipNotes).not.toHaveBeenCalled();
    expect(addNotes).not.toHaveBeenCalled();
  });
});
