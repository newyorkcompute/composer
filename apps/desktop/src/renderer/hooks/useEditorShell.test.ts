// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BROWSER_PANEL_DEFAULT_WIDTH,
  COMPOSER_PANEL_DEFAULT_WIDTH,
  EDITOR_SHELL_CSS_VARS,
  PIANO_ROLL_DEFAULT_HEIGHT,
  TRACK_HEADER_DEFAULT_WIDTH,
  clampToBounds,
  composerPanelDesktopBounds,
  composerPanelMobileBounds,
  effectivePianoRollHeight,
  pianoRollBounds,
} from "@/lib/editor/panel-resize";
import { DEFAULT_PIXELS_PER_BEAT, DEFAULT_TRACK_ROW_HEIGHT } from "@/lib/editor/zoom";
import { DEMO_PROJECT } from "@/lib/project";
import { useEditorShell } from "./useEditorShell";

const setMinPixelsPerBeat = vi.fn();
const setPixelsPerBeat = vi.fn();
const setTrackRowHeight = vi.fn();

vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: () => ({
    project: DEMO_PROJECT,
  }),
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
  bottomEditorCollapsed: false,
  arrangementReady: false,
};

describe("useEditorShell", () => {
  beforeEach(() => {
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

  it("returns clamped default panel sizes for the initial viewport", () => {
    const height = 800;
    const width = 1280;
    const pianoRollSizeBounds = pianoRollBounds(height);
    const composerDesktopBounds = composerPanelDesktopBounds(width);
    const composerMobileBounds = composerPanelMobileBounds(height);

    const { result } = renderHook(() => useEditorShell(defaultParams));

    expect(result.current.pianoRollSizeBounds).toEqual(pianoRollSizeBounds);
    expect(result.current.composerDesktopBounds).toEqual(composerDesktopBounds);
    expect(result.current.composerMobileBounds).toEqual(composerMobileBounds);
    expect(result.current.pianoRollExpandedHeight).toBe(
      clampToBounds(PIANO_ROLL_DEFAULT_HEIGHT, pianoRollSizeBounds),
    );
    expect(result.current.pianoRollHeight).toBe(
      effectivePianoRollHeight(
        result.current.pianoRollExpandedHeight,
        false,
        pianoRollSizeBounds,
      ),
    );
    expect(result.current.composerWidth).toBe(
      clampToBounds(COMPOSER_PANEL_DEFAULT_WIDTH, composerDesktopBounds),
    );
    expect(result.current.browserWidth).toBe(BROWSER_PANEL_DEFAULT_WIDTH);
    expect(result.current.trackHeaderWidth).toBe(TRACK_HEADER_DEFAULT_WIDTH);
    expect(result.current.pixelsPerBeat).toBe(DEFAULT_PIXELS_PER_BEAT);
    expect(result.current.trackRowHeight).toBe(DEFAULT_TRACK_ROW_HEIGHT);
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
});