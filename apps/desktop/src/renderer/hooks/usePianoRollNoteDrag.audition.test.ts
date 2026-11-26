// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { MidiClip, Project } from "@/lib/project";
import { DEMO_PROJECT } from "@/lib/project";
import { usePianoRollNoteDrag } from "./usePianoRollNoteDrag";

const testClip: MidiClip = {
  id: "clip-1",
  trackId: "trk-lead",
  name: "Test",
  startBeat: 0,
  durationBeats: 4,
  locked: false,
  notes: [
    { id: "note-b3", pitch: 59, startBeat: 0, durationBeats: 1, velocity: 98 },
  ],
};

function createPointerDownEvent(
  target: HTMLElement,
): React.PointerEvent<HTMLButtonElement> {
  const rect = target.getBoundingClientRect();
  return {
    button: 0,
    pointerId: 1,
    clientX: rect.left + 12,
    clientY: rect.top + 4,
    metaKey: false,
    ctrlKey: false,
    currentTarget: target,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as React.PointerEvent<HTMLButtonElement>;
}

describe("usePianoRollNoteDrag audition", () => {
  it("auditions on pointer down and releases on pointer up", () => {
    const auditionNoteOn = vi.fn();
    const auditionNoteOff = vi.fn();
    const noteDragRef = { current: null };
    const suppressGridClickRef = { current: false };

    const { result } = renderHook(() =>
      usePianoRollNoteDrag({
        noteDragRef,
        suppressGridClickRef,
        setDraggingNoteIds: vi.fn(),
        selectedClip: testClip,
        isPreviewClip: false,
        isLockedClip: false,
        selectedNoteIds: [],
        project: DEMO_PROJECT as Project,
        dispatch: vi.fn(),
        pixelsPerBeat: 24,
        rowHeight: 13,
        selectedSourceBounds: { startBeat: 0, durationBeats: 4 },
        snapBeats: null,
        commitClipNotes: vi.fn(),
        handleNoteSelection: vi.fn(),
        auditionNoteOn,
        auditionNoteOff,
      }),
    );

    const noteButton = document.createElement("button");
    document.body.appendChild(noteButton);

    act(() => {
      result.current.handleNotePointerDown(
        createPointerDownEvent(noteButton),
        "note-b3",
      );
    });

    expect(auditionNoteOn).toHaveBeenCalledWith(59, 98);

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointerup", { pointerId: 1, bubbles: true }),
      );
    });

    expect(auditionNoteOff).toHaveBeenCalledWith(59);
    noteButton.remove();
  });
});