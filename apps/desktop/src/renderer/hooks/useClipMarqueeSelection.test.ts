// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildClipGroupItems } from "@/lib/editor/clip-lane-selection";
import { NOTE_DRAG_THRESHOLD_PX } from "@/lib/editor/piano-roll-note-edit";
import type { MidiClip, Project } from "@/lib/project";
import { DEMO_PROJECT, createInitialStore } from "@/lib/project";
import { useClipMarqueeSelection } from "./useClipMarqueeSelection";

const MARQUEE_CLIP_A: MidiClip = {
  id: "clip-marquee-a",
  trackId: "trk-drums",
  name: "A",
  startBeat: 0,
  durationBeats: 8,
  locked: false,
  notes: [],
};

const MARQUEE_CLIP_B: MidiClip = {
  id: "clip-marquee-b",
  trackId: "trk-drums",
  name: "B",
  startBeat: 8,
  durationBeats: 8,
  locked: false,
  notes: [],
};

function marqueeProject(): Project {
  const tracks = DEMO_PROJECT.tracks.map((track) => {
    if (track.id === "trk-drums" && track.kind === "midi") {
      return { ...track, clips: [MARQUEE_CLIP_A, MARQUEE_CLIP_B] };
    }
    return { ...track, clips: [] };
  }) as Project["tracks"];

  return {
    ...DEMO_PROJECT,
    tracks,
    selection: {
      ...DEMO_PROJECT.selection,
      clipIds: [],
      trackIds: [],
    },
  };
}

function mockClipArea(element: HTMLDivElement) {
  element.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      width: 400,
      height: 160,
      right: 400,
      bottom: 160,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
}

function rowPointerDownEvent(
  row: HTMLDivElement,
  trackIndex: number,
  client: { clientX: number; clientY: number },
): React.PointerEvent<HTMLDivElement> {
  row.getBoundingClientRect = () =>
    ({
      left: 0,
      top: trackIndex * 48,
      width: 400,
      height: 48,
      right: 400,
      bottom: trackIndex * 48 + 48,
      x: 0,
      y: trackIndex * 48,
      toJSON: () => ({}),
    }) as DOMRect;

  return {
    button: 0,
    pointerId: 7,
    clientX: client.clientX,
    clientY: client.clientY,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    target: row,
    currentTarget: row,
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

describe("useClipMarqueeSelection", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "setTimeout",
      (handler: TimerHandler) => {
        if (typeof handler === "function") {
          handler();
        }
        return 0;
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("updates marquee preview while dragging and commits clip selection on pointer up", async () => {
    const project = marqueeProject();
    const store = createInitialStore(project);
    const clipAreaRef = { current: document.createElement("div") };
    mockClipArea(clipAreaRef.current);
    document.body.appendChild(clipAreaRef.current);

    const clipDragRef = { current: null };
    const suppressLaneClickRef = { current: false };
    const projectRef = { current: project };
    const storeRef = { current: store };
    const pixelsPerBeatRef = { current: 20 };
    const trackRowHeightRef = { current: 48 };
    const setClipIdsSelection = vi.fn();
    const handleLaneClick = vi.fn();

    const { result } = renderHook(() =>
      useClipMarqueeSelection({
        clipAreaRef,
        clipDragRef,
        suppressLaneClickRef,
        clipGroupItems: buildClipGroupItems(project.tracks),
        projectRef,
        storeRef,
        pixelsPerBeatRef,
        trackRowHeightRef,
        setClipIdsSelection,
        handleLaneClick,
      }),
    );

    const row = document.createElement("div");
    row.setPointerCapture = vi.fn();
    document.body.appendChild(row);

    const startX = 4;
    const startY = 20;

    act(() => {
      result.current.handleRowPointerDown(
        rowPointerDownEvent(row, 0, { clientX: startX, clientY: startY }),
        0,
        "trk-drums",
      );
    });

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 7,
          clientX: 180,
          clientY: startY + NOTE_DRAG_THRESHOLD_PX + 55,
          bubbles: true,
        }),
      );
    });
    await flushRaf();

    expect(result.current.marqueeRect).not.toBeNull();
    expect(result.current.marqueePreviewClipIds).toEqual(
      expect.arrayContaining(["clip-marquee-a", "clip-marquee-b"]),
    );

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 7,
          clientX: 180,
          clientY: startY + NOTE_DRAG_THRESHOLD_PX + 55,
          bubbles: true,
        }),
      );
    });

    expect(setClipIdsSelection).toHaveBeenCalledWith(
      expect.arrayContaining(["clip-marquee-a", "clip-marquee-b"]),
    );
    expect(handleLaneClick).not.toHaveBeenCalled();
    expect(result.current.marqueeRect).toBeNull();
    expect(result.current.marqueePreviewClipIds).toBeNull();
    row.remove();
    clipAreaRef.current.remove();
  });

  it("invokes lane click when pointer up happens without exceeding the drag threshold", () => {
    const project = marqueeProject();
    const store = createInitialStore(project);
    const clipAreaRef = { current: document.createElement("div") };
    mockClipArea(clipAreaRef.current);

    const setClipIdsSelection = vi.fn();
    const handleLaneClick = vi.fn();

    const { result } = renderHook(() =>
      useClipMarqueeSelection({
        clipAreaRef,
        clipDragRef: { current: null },
        suppressLaneClickRef: { current: false },
        clipGroupItems: buildClipGroupItems(project.tracks),
        projectRef: { current: project },
        storeRef: { current: store },
        pixelsPerBeatRef: { current: 20 },
        trackRowHeightRef: { current: 48 },
        setClipIdsSelection,
        handleLaneClick,
      }),
    );

    const row = document.createElement("div");
    row.setPointerCapture = vi.fn();

    act(() => {
      result.current.handleRowPointerDown(
        rowPointerDownEvent(row, 1, { clientX: 40, clientY: 72 }),
        1,
        "trk-bass",
      );
    });

    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 7,
          clientX: 41,
          clientY: 73,
          bubbles: true,
        }),
      );
    });

    expect(handleLaneClick).toHaveBeenCalledWith(2, "trk-bass");
    expect(setClipIdsSelection).not.toHaveBeenCalled();
    expect(result.current.marqueeRect).toBeNull();
  });

  it("ignores row pointer down while a clip drag session is active", () => {
    const project = marqueeProject();
    const store = createInitialStore(project);
    const clipAreaRef = { current: document.createElement("div") };
    mockClipArea(clipAreaRef.current);

    const setClipIdsSelection = vi.fn();
    const handleLaneClick = vi.fn();

    const { result } = renderHook(() =>
      useClipMarqueeSelection({
        clipAreaRef,
        clipDragRef: { current: { pointerId: 1 } },
        suppressLaneClickRef: { current: false },
        clipGroupItems: buildClipGroupItems(project.tracks),
        projectRef: { current: project },
        storeRef: { current: store },
        pixelsPerBeatRef: { current: 20 },
        trackRowHeightRef: { current: 48 },
        setClipIdsSelection,
        handleLaneClick,
      }),
    );

    const row = document.createElement("div");

    act(() => {
      result.current.handleRowPointerDown(
        rowPointerDownEvent(row, 0, { clientX: 10, clientY: 10 }),
        0,
        "trk-drums",
      );
    });

    expect(result.current.marqueeRect).toBeNull();
    expect(setClipIdsSelection).not.toHaveBeenCalled();
    expect(handleLaneClick).not.toHaveBeenCalled();
  });
});