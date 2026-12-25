// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getTrackReorderPreviewSnapshot,
  resetTrackReorderPreviewStoreForTests,
} from "@/lib/editor/track-reorder-ui-store";
import { DEMO_PROJECT } from "@composer/song";
import { useTrackReorder } from "./useTrackReorder";

vi.mock("@/lib/editor/track-reorder-overlay", () => ({
  hideTrackReorderOverlay: vi.fn(),
  paintTrackReorderOverlay: vi.fn(),
  showTrackReorderOverlay: vi.fn(),
}));

const TRACK_ROW_HEIGHT = 40;
const SCROLL_TOP = 0;
const SCROLL_VIEWPORT_TOP = 100;

function setupTrackListDom() {
  const scrollEl = document.createElement("div");
  scrollEl.className = "editor-track-scroll";
  vi.spyOn(scrollEl, "getBoundingClientRect").mockReturnValue({
    top: SCROLL_VIEWPORT_TOP,
    left: 0,
    width: 240,
    height: 400,
    right: 240,
    bottom: 500,
    x: 0,
    y: SCROLL_VIEWPORT_TOP,
    toJSON: () => ({}),
  });
  Object.defineProperty(scrollEl, "scrollTop", {
    configurable: true,
    value: SCROLL_TOP,
  });

  const list = document.createElement("div");
  scrollEl.appendChild(list);
  document.body.appendChild(scrollEl);

  const row = document.createElement("div");
  row.dataset.trackId = DEMO_PROJECT.tracks[0]!.id;
  vi.spyOn(row, "getBoundingClientRect").mockReturnValue({
    top: SCROLL_VIEWPORT_TOP,
    left: 0,
    width: 240,
    height: TRACK_ROW_HEIGHT,
    right: 240,
    bottom: SCROLL_VIEWPORT_TOP + TRACK_ROW_HEIGHT,
    x: 0,
    y: SCROLL_VIEWPORT_TOP,
    toJSON: () => ({}),
  });
  list.appendChild(row);

  const handle = document.createElement("button");
  row.appendChild(handle);

  return { scrollEl, list, row, handle };
}

function pointerMove(clientY: number) {
  act(() => {
    window.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId: 7,
        clientX: 24,
        clientY,
        bubbles: true,
      }),
    );
  });
}

function pointerUp(clientY: number) {
  act(() => {
    window.dispatchEvent(
      new PointerEvent("pointerup", {
        pointerId: 7,
        clientX: 24,
        clientY,
        bubbles: true,
      }),
    );
  });
}

function pointerCancel() {
  act(() => {
    window.dispatchEvent(
      new PointerEvent("pointercancel", {
        pointerId: 7,
        bubbles: true,
      }),
    );
  });
}

function createPointerDownEvent(
  target: HTMLElement,
  clientY: number,
): React.PointerEvent<HTMLElement> {
  return {
    button: 0,
    pointerId: 7,
    clientX: 24,
    clientY,
    currentTarget: target,
    preventDefault: vi.fn(),
  } as unknown as React.PointerEvent<HTMLElement>;
}

describe("useTrackReorder", () => {
  const dispatch = vi.fn();

  beforeEach(() => {
    dispatch.mockReset();
    resetTrackReorderPreviewStoreForTests();
    document.body.innerHTML = "";
  });

  it("publishes a preview while dragging and dispatches REORDER_TRACKS on commit", () => {
    const { list, handle } = setupTrackListDom();
    const listRef = { current: list };
    const track = DEMO_PROJECT.tracks[0]!;

    const { result } = renderHook(() =>
      useTrackReorder({
        project: DEMO_PROJECT,
        dispatch,
        trackRowHeight: TRACK_ROW_HEIGHT,
        listRef,
        resolveAccentColor: () => "#fff",
      }),
    );

    const startY = SCROLL_VIEWPORT_TOP + 10;
    // The lower half of the third row, so the track lands below it.
    const dropY = SCROLL_VIEWPORT_TOP + TRACK_ROW_HEIGHT * 3 - 10;

    act(() => {
      result.current.beginTrackDrag(createPointerDownEvent(handle, startY), track);
    });
    pointerMove(dropY);

    expect(getTrackReorderPreviewSnapshot()).toEqual({
      trackId: track.id,
      fromIndex: 0,
      toIndex: 2,
    });

    pointerUp(dropY);

    expect(dispatch).toHaveBeenCalledWith({
      type: "REORDER_TRACKS",
      trackId: track.id,
      toIndex: 2,
    });
    expect(getTrackReorderPreviewSnapshot()).toBeNull();
  });

  it("does not dispatch when the drop target matches the source index", () => {
    const { list, handle } = setupTrackListDom();
    const listRef = { current: list };
    const track = DEMO_PROJECT.tracks[0]!;

    const { result } = renderHook(() =>
      useTrackReorder({
        project: DEMO_PROJECT,
        dispatch,
        trackRowHeight: TRACK_ROW_HEIGHT,
        listRef,
        resolveAccentColor: () => "#fff",
      }),
    );

    const y = SCROLL_VIEWPORT_TOP + 10;

    act(() => {
      result.current.beginTrackDrag(createPointerDownEvent(handle, y), track);
    });
    const dropY = y + 5;
    pointerMove(dropY);
    pointerUp(dropY);

    expect(dispatch).not.toHaveBeenCalled();
  });

  it("does not dispatch when the drag is cancelled", () => {
    const { list, handle } = setupTrackListDom();
    const listRef = { current: list };
    const track = DEMO_PROJECT.tracks[0]!;

    const { result } = renderHook(() =>
      useTrackReorder({
        project: DEMO_PROJECT,
        dispatch,
        trackRowHeight: TRACK_ROW_HEIGHT,
        listRef,
        resolveAccentColor: () => "#fff",
      }),
    );

    const startY = SCROLL_VIEWPORT_TOP + 10;
    const moveY = SCROLL_VIEWPORT_TOP + TRACK_ROW_HEIGHT + 10;

    act(() => {
      result.current.beginTrackDrag(createPointerDownEvent(handle, startY), track);
    });
    pointerMove(moveY);
    pointerCancel();

    expect(dispatch).not.toHaveBeenCalled();
    expect(getTrackReorderPreviewSnapshot()).toBeNull();
  });

  it("does not dispatch when the pointer is released before crossing the drag threshold", () => {
    const { list, handle } = setupTrackListDom();
    const listRef = { current: list };
    const track = DEMO_PROJECT.tracks[0]!;

    const { result } = renderHook(() =>
      useTrackReorder({
        project: DEMO_PROJECT,
        dispatch,
        trackRowHeight: TRACK_ROW_HEIGHT,
        listRef,
        resolveAccentColor: () => "#fff",
      }),
    );

    // Close enough to the row's edge that these 2 px would change the order.
    const y = SCROLL_VIEWPORT_TOP + TRACK_ROW_HEIGHT - 1;

    act(() => {
      result.current.beginTrackDrag(createPointerDownEvent(handle, y), track);
    });
    pointerMove(y + 2);
    expect(getTrackReorderPreviewSnapshot()).toBeNull();
    pointerUp(y + 2);

    expect(dispatch).not.toHaveBeenCalled();
  });
});