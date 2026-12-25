// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildClipGroupItems } from "@/lib/editor/clip-lane-selection";
import { NOTE_DRAG_THRESHOLD_PX } from "@/lib/editor/piano-roll-note-edit";
import type { MidiClip, Project } from "@composer/song";
import { DEMO_PROJECT, createInitialStore } from "@composer/song";
import { useClipMarqueeSelection } from "./useClipMarqueeSelection";
import { flushRaf } from "../../test/flush-raf";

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
        "trk-drums",
      );
    });

    expect(result.current.marqueeRect).toBeNull();
    expect(setClipIdsSelection).not.toHaveBeenCalled();
    expect(handleLaneClick).not.toHaveBeenCalled();
  });

  function renderMarquee(clipIds: string[] = []) {
    const base = marqueeProject();
    const project = { ...base, selection: { ...base.selection, clipIds } };
    const area = document.createElement("div");
    mockClipArea(area);
    const background = document.createElement("div");
    background.setPointerCapture = vi.fn();
    const setClipIdsSelection = vi.fn();
    const handleLaneClick = vi.fn();
    const { result } = renderHook(() =>
      useClipMarqueeSelection({
        clipAreaRef: { current: area },
        clipDragRef: { current: null },
        suppressLaneClickRef: { current: false },
        clipGroupItems: buildClipGroupItems(project.tracks),
        projectRef: { current: project },
        storeRef: { current: createInitialStore(project) },
        pixelsPerBeatRef: { current: 20 },
        trackRowHeightRef: { current: 48 },
        setClipIdsSelection,
        handleLaneClick,
      }),
    );
    const press = (
      target: HTMLElement,
      client: { clientX: number; clientY: number },
      keys: { shiftKey?: boolean } = {},
    ) =>
      act(() => {
        result.current.handleBackgroundPointerDown({
          button: 0,
          pointerId: 7,
          shiftKey: false,
          metaKey: false,
          ctrlKey: false,
          ...client,
          ...keys,
          target,
          currentTarget: background,
        } as unknown as React.PointerEvent<HTMLDivElement>);
      });
    const pointer = (type: string, clientX: number, clientY: number) =>
      act(async () => {
        window.dispatchEvent(new PointerEvent(type, { pointerId: 7, clientX, clientY }));
        await flushRaf();
      });
    return { result, area, background, press, pointer, setClipIdsSelection, handleLaneClick };
  }

  it("selects clips with a box that starts below the tracks", async () => {
    const { area, press, pointer, setClipIdsSelection } = renderMarquee();
    press(area, { clientX: 300, clientY: 600 });
    await pointer("pointermove", 200, 20);
    await pointer("pointerup", 200, 20);
    expect(setClipIdsSelection).toHaveBeenCalledWith(["clip-marquee-b"]);
  });

  it("selects clips with a box that starts after the end of the song", async () => {
    const { background, press, pointer, setClipIdsSelection } = renderMarquee();
    press(background, { clientX: 900, clientY: 40 });
    await pointer("pointermove", 100, 20);
    await pointer("pointerup", 100, 20);
    expect(setClipIdsSelection).toHaveBeenCalledWith(["clip-marquee-a", "clip-marquee-b"]);
  });

  it("adds to the selection with Shift from below the tracks", async () => {
    const { area, press, pointer, setClipIdsSelection } = renderMarquee(["clip-marquee-a"]);
    press(area, { clientX: 300, clientY: 600 }, { shiftKey: true });
    await pointer("pointermove", 200, 20);
    await pointer("pointerup", 200, 20);
    expect(setClipIdsSelection).toHaveBeenCalledWith(["clip-marquee-a", "clip-marquee-b"]);
  });

  it("does nothing on a click below the tracks", async () => {
    const { area, press, pointer, setClipIdsSelection, handleLaneClick } = renderMarquee();
    press(area, { clientX: 300, clientY: 600 });
    await pointer("pointerup", 300, 600);
    expect(setClipIdsSelection).not.toHaveBeenCalled();
    expect(handleLaneClick).not.toHaveBeenCalled();
  });

  it("leaves a press on a clip to the clip", () => {
    const { result, press } = renderMarquee();
    press(document.createElement("div"), { clientX: 10, clientY: 10 });
    expect(result.current.marqueeDragRef.current).toBeNull();
  });

  it("keeps the start of the box in place while the view scrolls", async () => {
    const { result, area, press, pointer } = renderMarquee();
    press(area, { clientX: 300, clientY: 150 });
    const scrolled = { ...area.getBoundingClientRect(), left: -100, right: 300, x: -100 };
    area.getBoundingClientRect = () => scrolled as DOMRect;
    await pointer("pointermove", 250, 20);
    expect(result.current.marqueeRect).toMatchObject({ left: 300, width: 50 });
    await pointer("pointercancel", 250, 20);
  });
});
