// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import {
  getAutomationLaneUiSnapshot,
  resetAutomationLaneUiStoreForTests,
} from "@/lib/editor/automation-lane-ui-store";
import { DEMO_PROJECT } from "@composer/song";
import { useTrackKeyboardShortcuts } from "./useTrackKeyboardShortcuts";

const dispatch = vi.fn();

let mockProject = {
  ...DEMO_PROJECT,
  selection: {
    ...DEMO_PROJECT.selection,
    trackIds: [DEMO_PROJECT.tracks[0]!.id],
    clipIds: [],
    noteIds: [],
  },
};

vi.mock("./useProjectStore", () => ({
  useProjectStore: () => ({
    project: mockProject,
    dispatch,
  }),
}));

function keyDown(
  key: string,
  target: EventTarget = document.body,
  init: Partial<KeyboardEventInit> = {},
) {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    ...init,
  });
  Object.defineProperty(event, "target", { value: target });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
}

describe("useTrackKeyboardShortcuts", () => {
  beforeEach(() => {
    dispatch.mockReset();
    setActiveEditingSurface("arrangement");
    mockProject = {
      ...DEMO_PROJECT,
      selection: {
        ...DEMO_PROJECT.selection,
        trackIds: [DEMO_PROJECT.tracks[0]!.id],
        clipIds: [],
        noteIds: [],
      },
    };
  });

  it("toggles mute on the selected track", () => {
    renderHook(() => useTrackKeyboardShortcuts());
    const track = DEMO_PROJECT.tracks[0]!;

    keyDown("m");

    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_TRACK_MUTE",
      trackIds: [track.id],
      mute: !track.mute,
    });
  });

  it.each([
    { key: "m", setting: "mute", type: "SET_TRACK_MUTE", target: "trackIds" },
    { key: "s", setting: "solo", type: "SET_CHANNEL_SOLO", target: "channelIds" },
  ])("sets $setting on every selected track, and clears it once all have it", ({ key, setting, type, target }) => {
    const ids = DEMO_PROJECT.tracks.slice(0, 2).map(({ id }) => id);
    const selectWith = (on: readonly string[]) => {
      mockProject = {
        ...mockProject,
        tracks: DEMO_PROJECT.tracks.map((track) => ({ ...track, [setting]: on.includes(track.id) })),
        selection: { ...mockProject.selection, trackIds: ids },
      };
    };
    selectWith(ids.slice(0, 1));
    const { rerender } = renderHook(() => useTrackKeyboardShortcuts());
    keyDown(key);
    expect(dispatch).toHaveBeenLastCalledWith({ type, [target]: ids, [setting]: true });

    selectWith(ids);
    rerender();
    keyDown(key);
    expect(dispatch).toHaveBeenLastCalledWith({ type, [target]: ids, [setting]: false });
  });

  it("shows and hides the selected track's automation with A", () => {
    resetAutomationLaneUiStoreForTests();
    renderHook(() => useTrackKeyboardShortcuts());

    keyDown("a", document.body, { metaKey: true });
    expect(getAutomationLaneUiSnapshot().visible).toBe(false);
    keyDown("a");
    expect(getAutomationLaneUiSnapshot()).toMatchObject({
      visible: true,
      channelId: DEMO_PROJECT.tracks[0]!.id,
    });
    keyDown("a", document.body, { repeat: true });
    expect(getAutomationLaneUiSnapshot().visible).toBe(true);
    keyDown("a");
    expect(getAutomationLaneUiSnapshot().visible).toBe(false);
  });

  it("removes selected tracks on Delete", () => {
    renderHook(() => useTrackKeyboardShortcuts());

    keyDown("Delete");

    expect(dispatch).toHaveBeenCalledWith({
      type: "REMOVE_TRACKS",
      trackIds: [DEMO_PROJECT.tracks[0]!.id],
    });
  });

  it("ignores shortcuts while typing in an input", () => {
    renderHook(() => useTrackKeyboardShortcuts());
    const input = document.createElement("input");
    document.body.appendChild(input);

    keyDown("m", input);

    expect(dispatch).not.toHaveBeenCalled();
    input.remove();
  });

  it("ignores shortcuts when the active editing surface is not arrangement", () => {
    setActiveEditingSurface("piano-roll");
    renderHook(() => useTrackKeyboardShortcuts());

    keyDown("m");

    expect(dispatch).not.toHaveBeenCalled();
  });
});