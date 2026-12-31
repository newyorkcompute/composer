// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  EDITOR_SHELL_CSS_VARS,
  clampToBounds,
  composerPanelDesktopBounds,
  composerPanelMobileBounds,
  pianoRollBounds,
} from "@/lib/editor/panel-resize";
import { DEFAULT_PIXELS_PER_BEAT, DEFAULT_TRACK_ROW_HEIGHT } from "@/lib/editor/zoom";
import { DEMO_PROJECT, EMPTY_PROJECT } from "@composer/song";
import { songEndBeat } from "@composer/song/song-end";
import { useEditorShell } from "./useEditorShell";

const setMinPixelsPerBeat = vi.fn();
const setPixelsPerBeat = vi.fn();
const setTrackRowHeight = vi.fn();

let opened = { project: DEMO_PROJECT, projectGeneration: 1 };
vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: () => opened,
}));

vi.mock("@/hooks/useArrangementZoom", () => ({
  useArrangementZoom: () => ({
    pixelsPerBeat: DEFAULT_PIXELS_PER_BEAT,
    trackRowHeight: DEFAULT_TRACK_ROW_HEIGHT,
    minPixelsPerBeat: 8,
    setMinPixelsPerBeat,
    setPixelsPerBeat,
    setTrackRowHeight,
  }),
}));

const defaultParams = {
  composerOpen: false,
  browserOpen: true,
  bottomPanel: "clip" as const,
  arrangementReady: false,
};

describe("useEditorShell", () => {
  beforeEach(() => {
    opened = { project: DEMO_PROJECT, projectGeneration: 1 };
    setMinPixelsPerBeat.mockReset();
    setPixelsPerBeat.mockReset();
    setTrackRowHeight.mockReset();
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 1280,
    });
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 800,
    });
  });

  it("updates composerWidth when setComposerPanelWidth commits a new width", () => {
    const { result } = renderHook(() => useEditorShell(defaultParams));
    const nextWidth = result.current.composerDesktopBounds.min + 40;

    act(() => {
      result.current.setComposerPanelWidth(nextWidth);
    });

    expect(result.current.composerWidth).toBe(
      clampToBounds(nextWidth, result.current.composerDesktopBounds),
    );
  });

  it("writes the piano roll height CSS variable when previewPianoRollHeight runs", () => {
    const { result } = renderHook(() => useEditorShell(defaultParams));
    const shell = document.createElement("div");

    act(() => {
      result.current.shellRef.current = shell;
      result.current.previewPianoRollHeight(248);
    });

    expect(shell.style.getPropertyValue(EDITOR_SHELL_CSS_VARS.pianoRollHeight)).toBe(
      "248px",
    );
  });

  it("scrolls the clip viewport when revealSelectedTrack targets an off-screen track", () => {
    const { result } = renderHook(() => useEditorShell(defaultParams));
    const clipScroll = document.createElement("div");
    Object.defineProperty(clipScroll, "clientHeight", {
      configurable: true,
      value: 100,
    });
    clipScroll.scrollTop = 200;

    act(() => {
      result.current.clipScrollRef.current = clipScroll;
    });

    const trackIndex = 2;
    const trackTop = trackIndex * DEFAULT_TRACK_ROW_HEIGHT;

    act(() => {
      result.current.revealSelectedTrack(trackIndex);
    });

    expect(clipScroll.scrollTop).toBe(trackTop);
  });

  it("fits the song from its start to its last clip, not the empty bars after it", () => {
    const { result } = renderHook(() => useEditorShell(defaultParams));
    const clipScroll = document.createElement("div");
    const songEnd = songEndBeat(DEMO_PROJECT);
    Object.defineProperty(clipScroll, "clientWidth", { value: songEnd * 10 });
    clipScroll.scrollLeft = 300;

    act(() => {
      result.current.clipScrollRef.current = clipScroll;
      result.current.fitSong();
    });

    expect(setPixelsPerBeat).toHaveBeenCalledWith(10);
    expect(clipScroll.scrollLeft).toBe(0);
  });

  /** Shows an empty song in a window of this width, then puts the demo song in its place. */
  function fillEmptySong({ width, projectGeneration = 1 }: { width: number; projectGeneration?: number }) {
    opened = { project: EMPTY_PROJECT, projectGeneration: 1 };
    const { result, rerender } = renderHook(() =>
      useEditorShell({ ...defaultParams, arrangementReady: true }),
    );
    const clipScroll = document.createElement("div");
    Object.defineProperty(clipScroll, "clientWidth", { value: width });
    result.current.clipScrollRef.current = clipScroll;
    opened = { project: DEMO_PROJECT, projectGeneration };
    rerender();
  }

  it("shows a whole new song that is longer than the window", () => {
    fillEmptySong({ width: songEndBeat(DEMO_PROJECT) * 10 });
    expect(setPixelsPerBeat).toHaveBeenCalledExactlyOnceWith(10);
  });

  it("keeps the zoom for a new song that already fits, and for a saved one that opens", () => {
    const songWidth = songEndBeat(DEMO_PROJECT) * DEFAULT_PIXELS_PER_BEAT;
    fillEmptySong({ width: songWidth });
    fillEmptySong({ width: songWidth / 2, projectGeneration: 2 });
    expect(setPixelsPerBeat).not.toHaveBeenCalled();
  });

  it("recomputes viewport-dependent bounds when the window resizes", () => {
    const { result } = renderHook(() => useEditorShell(defaultParams));
    const nextWidth = 640;
    const nextHeight = 480;

    act(() => {
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: nextWidth,
      });
      Object.defineProperty(window, "innerHeight", {
        configurable: true,
        value: nextHeight,
      });
      window.dispatchEvent(new Event("resize"));
    });

    expect(result.current.pianoRollSizeBounds).toEqual(pianoRollBounds(nextHeight));
    expect(result.current.composerDesktopBounds).toEqual(
      composerPanelDesktopBounds(nextWidth),
    );
    expect(result.current.composerMobileBounds).toEqual(
      composerPanelMobileBounds(nextHeight),
    );
  });

  it("zooms horizontally on ctrl-wheel over the clip scroll and ignores plain wheel", async () => {
    vi.useFakeTimers();
    const clipScroll = document.createElement("div");
    const timelineScroll = document.createElement("div");
    Object.defineProperty(clipScroll, "clientWidth", {
      configurable: true,
      value: 800,
    });
    Object.defineProperty(clipScroll, "clientHeight", {
      configurable: true,
      value: 400,
    });
    clipScroll.scrollLeft = 0;
    clipScroll.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 800, height: 400 }) as DOMRect;
    timelineScroll.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 800, height: 40 }) as DOMRect;

    const { result, rerender } = renderHook(
      ({ arrangementReady }: { arrangementReady: boolean }) =>
        useEditorShell({ ...defaultParams, arrangementReady }),
      { initialProps: { arrangementReady: false } },
    );

    act(() => {
      result.current.clipScrollRef.current = clipScroll;
      result.current.timelineScrollRef.current = timelineScroll;
      rerender({ arrangementReady: true });
    });

    const zoomWheel = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
      deltaY: -120,
      clientX: 200,
    });

    act(() => {
      clipScroll.dispatchEvent(zoomWheel);
    });

    await act(async () => {
      await Promise.resolve();
      vi.advanceTimersByTime(80);
    });

    expect(setPixelsPerBeat).toHaveBeenCalled();
    expect(setPixelsPerBeat.mock.calls.at(-1)?.[0]).not.toBe(DEFAULT_PIXELS_PER_BEAT);

    setPixelsPerBeat.mockClear();
    const plainWheel = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaY: 120,
    });

    act(() => {
      clipScroll.dispatchEvent(plainWheel);
    });

    expect(setPixelsPerBeat).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("writes composer and track header preview CSS variables", () => {
    const { result } = renderHook(() => useEditorShell(defaultParams));
    const shell = document.createElement("div");

    act(() => {
      result.current.shellRef.current = shell;
      result.current.previewComposerPanelWidth(312);
      result.current.previewTrackHeaderWidth(144);
    });

    expect(shell.style.getPropertyValue(EDITOR_SHELL_CSS_VARS.composerPanelWidth)).toBe(
      "312px",
    );
    expect(shell.style.getPropertyValue(EDITOR_SHELL_CSS_VARS.trackHeaderWidth)).toBe(
      "144px",
    );
  });
});