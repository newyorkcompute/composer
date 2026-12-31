// @vitest-environment jsdom
import "../../test/setup-react";
import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { DEFAULT_PIXELS_PER_BEAT } from "@/lib/editor/zoom";
import { DEMO_PROJECT, EMPTY_PROJECT, type Project } from "@composer/song";
import { songEndBeat } from "@composer/song/song-end";
import { ArrangementZoomProvider } from "./useArrangementZoom";
import { useEditorShell } from "./useEditorShell";

let opened = { project: EMPTY_PROJECT, projectGeneration: 1 };
vi.mock("@/hooks/useProjectStore", () => ({ useProjectStore: () => opened }));

const SONG_BEATS = songEndBeat(DEMO_PROJECT);

/** Shows an empty song in a window of this width, puts another in its place, and returns the zoom. */
function fillEmptySong({ width, scrollLeft = 0, projectGeneration = 1, emptyBars = EMPTY_PROJECT.lengthBars, filled = DEMO_PROJECT }: {
  width: number;
  scrollLeft?: number;
  projectGeneration?: number;
  emptyBars?: number;
  filled?: Project;
}) {
  opened = { project: { ...EMPTY_PROJECT, lengthBars: emptyBars }, projectGeneration: 1 };
  const clipScroll = document.createElement("div");
  Object.defineProperty(clipScroll, "clientWidth", { value: width });
  clipScroll.scrollLeft = scrollLeft;
  const { result, rerender } = renderHook(
    () => {
      const shell = useEditorShell({
        composerOpen: false,
        browserOpen: false,
        bottomPanel: null,
        arrangementReady: true,
      });
      shell.clipScrollRef.current = clipScroll;
      return shell;
    },
    { wrapper: ArrangementZoomProvider },
  );
  opened = { project: filled, projectGeneration };
  rerender();
  return { zoom: result.current.pixelsPerBeat, scrollLeft: clipScroll.scrollLeft };
}

it("shows a whole new song that is longer than the window", () => {
  expect(fillEmptySong({ width: SONG_BEATS * 10 }).zoom).toBeCloseTo(10);
});

it("zooms out further than a shorter empty song allowed", () => {
  expect(fillEmptySong({ width: SONG_BEATS * 10, emptyBars: 1 }).zoom).toBeCloseTo(10);
});

it("goes back to the start when the empty song was scrolled past the new one", () => {
  const shown = fillEmptySong({ width: SONG_BEATS * 10, scrollLeft: SONG_BEATS * 100 });
  expect(shown.zoom).toBeCloseTo(10);
  expect(shown.scrollLeft).toBe(0);
});

it("keeps the zoom for a new song that already fits", () => {
  expect(fillEmptySong({ width: SONG_BEATS * DEFAULT_PIXELS_PER_BEAT }).zoom).toBe(DEFAULT_PIXELS_PER_BEAT);
});

it("keeps the zoom for a saved song that opens", () => {
  expect(fillEmptySong({ width: SONG_BEATS * 10, projectGeneration: 2 }).zoom).toBe(DEFAULT_PIXELS_PER_BEAT);
});

it("stays with a clip that someone drew further along", () => {
  const track = DEMO_PROJECT.tracks.find(({ clips }) => clips.length > 0)!;
  const clip = { ...track.clips[0]!, startBeat: 64, durationBeats: 4 };
  const filled = { ...EMPTY_PROJECT, tracks: [{ ...track, clips: [clip] }] } as Project;
  const scrollLeft = 60 * DEFAULT_PIXELS_PER_BEAT;
  expect(fillEmptySong({ width: 20 * DEFAULT_PIXELS_PER_BEAT, scrollLeft, filled })).toEqual({
    zoom: DEFAULT_PIXELS_PER_BEAT,
    scrollLeft,
  });
});
