// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { MidiClip, Project } from "@composer/song";
import { DEMO_PROJECT } from "@composer/song";
import { NOTE_DRAG_THRESHOLD_PX } from "@/lib/editor/piano-roll-note-edit";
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
  overrides: Partial<{ clientX: number; clientY: number }> = {},
): React.PointerEvent<HTMLButtonElement> {
  const rect = target.getBoundingClientRect();
  return {
    button: 0,
    pointerId: 1,
    clientX: overrides.clientX ?? rect.left + 12,
    clientY: overrides.clientY ?? rect.top + 4,
    metaKey: false,
    ctrlKey: false,
    currentTarget: target,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as React.PointerEvent<HTMLButtonElement>;
}

function flushRaf(): Promise<void> {
  return act(async () => {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  });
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

  it("re-auditions each discrete pitch change while dragging vertically", async () => {
    const auditionNoteOn = vi.fn();
    const auditionNoteOff = vi.fn();
    const noteDragRef = { current: null };
    const suppressGridClickRef = { current: false };
    const rowHeight = 13;

    const { result } = renderHook(() =>
      usePianoRollNoteDrag({
        noteDragRef,
        suppressGridClickRef,
        setDraggingNoteIds: vi.fn(),
        selectedClip: testClip,
        isPreviewClip: false,
        isLockedClip: false,
        selectedNoteIds: ["note-b3"],
        project: DEMO_PROJECT as Project,
        dispatch: vi.fn(),
        pixelsPerBeat: 24,
        rowHeight,
        selectedSourceBounds: { startBeat: 0, durationBeats: 4 },
        snapBeats: null,
        commitClipNotes: vi.fn(),
        handleNoteSelection: vi.fn(),
        auditionNoteOn,
        auditionNoteOff,
      }),
    );

    const noteButton = document.createElement("button");
    Object.defineProperty(noteButton, "getBoundingClientRect", {
      value: () => ({
        left: 100,
        top: 200,
        right: 140,
        bottom: 213,
        width: 40,
        height: 13,
        x: 100,
        y: 200,
        toJSON: () => {},
      }),
    });
    document.body.appendChild(noteButton);

    const startX = 112;
    const startY = 204;

    act(() => {
      result.current.handleNotePointerDown(
        createPointerDownEvent(noteButton, { clientX: startX, clientY: startY }),
        "note-b3",
      );
    });

    expect(auditionNoteOn).toHaveBeenCalledTimes(1);
    expect(auditionNoteOn).toHaveBeenLastCalledWith(59, 98);
    auditionNoteOn.mockClear();
    auditionNoteOff.mockClear();

    // Exceed drag threshold without changing pitch (horizontal nudge).
    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 1,
          clientX: startX + NOTE_DRAG_THRESHOLD_PX + 1,
          clientY: startY,
          bubbles: true,
        }),
      );
    });
    await flushRaf();
    expect(auditionNoteOn).not.toHaveBeenCalled();
    expect(auditionNoteOff).not.toHaveBeenCalled();

    // Move up one row → pitch 60.
    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 1,
          clientX: startX + NOTE_DRAG_THRESHOLD_PX + 1,
          clientY: startY - rowHeight,
          bubbles: true,
        }),
      );
    });
    await flushRaf();
    expect(auditionNoteOff).toHaveBeenCalledWith(59);
    expect(auditionNoteOn).toHaveBeenCalledWith(60, 98);

    auditionNoteOn.mockClear();
    auditionNoteOff.mockClear();

    // Move up another row → pitch 61.
    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 1,
          clientX: startX + NOTE_DRAG_THRESHOLD_PX + 1,
          clientY: startY - rowHeight * 2,
          bubbles: true,
        }),
      );
    });
    await flushRaf();
    expect(auditionNoteOff).toHaveBeenCalledWith(60);
    expect(auditionNoteOn).toHaveBeenCalledWith(61, 98);

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 1,
          clientX: startX + NOTE_DRAG_THRESHOLD_PX + 1,
          clientY: startY - rowHeight * 2,
          bubbles: true,
        }),
      );
    });

    expect(auditionNoteOff).toHaveBeenCalledWith(61);
    noteButton.remove();
  });
});
