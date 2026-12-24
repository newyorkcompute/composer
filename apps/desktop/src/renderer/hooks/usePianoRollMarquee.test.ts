// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MidiClip, Project } from "@composer/song";
import { DEMO_PROJECT } from "@composer/song";
import { NOTE_DRAG_THRESHOLD_PX } from "@/lib/editor/piano-roll-note-edit";
import { pitchToY } from "@/lib/editor/piano-roll";
import { usePianoRollMarquee } from "./usePianoRollMarquee";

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

const pixelsPerBeat = 24;
const rowHeight = 13;
const contentWidth = 200;
const rollHeight = 1200;

function createPointerDownEvent(
  target: HTMLElement,
  overrides: Partial<{
    clientX: number;
    clientY: number;
    shiftKey: boolean;
  }> = {},
): React.PointerEvent<HTMLDivElement> {
  const rect = target.getBoundingClientRect();
  return {
    button: 0,
    pointerId: 1,
    clientX: overrides.clientX ?? rect.left + 8,
    clientY: overrides.clientY ?? rect.top + pitchToY(59, rowHeight) + 6,
    metaKey: false,
    ctrlKey: false,
    shiftKey: overrides.shiftKey ?? false,
    currentTarget: target,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as React.PointerEvent<HTMLDivElement>;
}

function flushRaf(): Promise<void> {
  return act(async () => {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  });
}

describe("usePianoRollMarquee", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it("selects notes inside the marquee after a drag above the threshold", async () => {
    const dispatch = vi.fn();
    const grid = document.createElement("div");
    Object.defineProperty(grid, "getBoundingClientRect", {
      value: () => ({
        left: 100,
        top: 50,
        right: 500,
        bottom: 650,
        width: 400,
        height: 600,
        x: 100,
        y: 50,
        toJSON: () => {},
      }),
    });
    document.body.appendChild(grid);

    const startX = 100 + 2;
    const startY = 50 + pitchToY(59, rowHeight) + 2;

    const { result } = renderHook(() =>
      usePianoRollMarquee({
        gridContentRef: { current: grid },
        noteDragRef: { current: null },
        suppressGridClickRef: { current: false },
        selectedClipRef: { current: testClip },
        isPreviewClipRef: { current: false },
        project: DEMO_PROJECT as Project,
        dispatch,
        selectedNoteIds: [],
        contentWidthRef: { current: contentWidth },
        rollHeightRef: { current: rollHeight },
        pixelsPerBeat,
        rowHeight,
        updateGridPointerRef: { current: vi.fn() },
      }),
    );

    act(() => {
      result.current.handleGridPointerDown(
        createPointerDownEvent(grid, { clientX: startX, clientY: startY }),
      );
    });

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 1,
          clientX: startX + NOTE_DRAG_THRESHOLD_PX + 20,
          clientY: startY + NOTE_DRAG_THRESHOLD_PX + 20,
          bubbles: true,
        }),
      );
    });
    await flushRaf();

    expect(result.current.marqueePreviewNoteIds).toEqual(["note-b3"]);

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 1,
          clientX: startX + NOTE_DRAG_THRESHOLD_PX + 20,
          clientY: startY + NOTE_DRAG_THRESHOLD_PX + 20,
          bubbles: true,
        }),
      );
    });

    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_SELECTION",
      selection: expect.objectContaining({ noteIds: ["note-b3"] }),
    });
    expect(result.current.marqueePreviewNoteIds).toBeNull();
  });

  it("does not change selection after a tiny drag below the threshold", async () => {
    const dispatch = vi.fn();
    const grid = document.createElement("div");
    Object.defineProperty(grid, "getBoundingClientRect", {
      value: () => ({
        left: 0,
        top: 0,
        right: 400,
        bottom: 600,
        width: 400,
        height: 600,
        x: 0,
        y: 0,
        toJSON: () => {},
      }),
    });
    document.body.appendChild(grid);

    const startX = 12;
    const startY = pitchToY(59, rowHeight) + 6;

    const { result } = renderHook(() =>
      usePianoRollMarquee({
        gridContentRef: { current: grid },
        noteDragRef: { current: null },
        suppressGridClickRef: { current: false },
        selectedClipRef: { current: testClip },
        isPreviewClipRef: { current: false },
        project: DEMO_PROJECT as Project,
        dispatch,
        selectedNoteIds: [],
        contentWidthRef: { current: contentWidth },
        rollHeightRef: { current: rollHeight },
        pixelsPerBeat,
        rowHeight,
        updateGridPointerRef: { current: vi.fn() },
      }),
    );

    act(() => {
      result.current.handleGridPointerDown(
        createPointerDownEvent(grid, { clientX: startX, clientY: startY }),
      );
    });

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 1,
          clientX: startX + 1,
          clientY: startY + 1,
          bubbles: true,
        }),
      );
    });
    await flushRaf();

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 1,
          clientX: startX + 1,
          clientY: startY + 1,
          bubbles: true,
        }),
      );
    });

    expect(dispatch).not.toHaveBeenCalled();
    expect(result.current.marqueePreviewNoteIds).toBeNull();
  });
});