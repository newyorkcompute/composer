// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MidiClip, Project } from "@composer/song";
import { DEMO_PROJECT, createInitialStore } from "@composer/song";
import type { ClipGroupItem } from "@composer/song/clip-edit";

const { getCurrentBeat } = vi.hoisted(() => ({
  getCurrentBeat: vi.fn(() => 10),
}));

let dispatch = vi.fn();
let project: Project;

vi.mock("@/lib/audio/audio-engine", () => ({
  audioEngine: {
    getCurrentBeat,
  },
}));

let projectGeneration = 1;

vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: () => ({
    project,
    store: createInitialStore(project),
    dispatch,
    projectGeneration,
  }),
}));

vi.mock("./useArrangementSession", () => ({
  useArrangementSession: () => ({ snapMode: "beat" as const }),
}));

vi.mock("@/lib/editor/active-editing-surface", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/editor/active-editing-surface")>();
  return {
    ...actual,
    getActiveEditingSurface: () => "arrangement" as const,
  };
});

import {
  resolveSplitBeatAtActionTime,
  buildSplitPatches,
  useArrangementClipCommands,
} from "./useArrangementClipCommands";

const midiClip: MidiClip = {
  id: "clip-1",
  trackId: "trk-1",
  name: "Clip",
  startBeat: 8,
  durationBeats: 4,
  locked: false,
  notes: [],
};

function midiItem(
  clip: MidiClip,
  overrides: Partial<ClipGroupItem> = {},
): ClipGroupItem {
  return {
    kind: "midi",
    trackId: clip.trackId,
    trackIndex: 0,
    clip,
    ...overrides,
  };
}

describe("resolveSplitBeatAtActionTime", () => {
  it("reads the engine beat at call time without a React subscription", () => {
    getCurrentBeat.mockReturnValue(10.3);
    expect(resolveSplitBeatAtActionTime("beat", 4)).toBe(10);
    expect(getCurrentBeat).toHaveBeenCalledTimes(1);

    getCurrentBeat.mockReturnValue(11.7);
    expect(resolveSplitBeatAtActionTime("beat", 4)).toBe(12);
    expect(getCurrentBeat).toHaveBeenCalledTimes(2);
  });
});

describe("buildSplitPatches", () => {
  it("splits only unlocked clips whose interior contains the split beat", () => {
    const items = [
      midiItem(midiClip),
      midiItem({ ...midiClip, id: "clip-2", locked: true }),
      midiItem({
        ...midiClip,
        id: "clip-3",
        startBeat: 0,
        durationBeats: 4,
      }),
    ];

    const splitClipIds = (splitBeat: number) =>
      buildSplitPatches(items, splitBeat).patches.flatMap((patch) =>
        patch.type === "replaceMidiClip" ? [patch.clip.id] : [],
      );
    expect(splitClipIds(10)).toEqual(["clip-1"]);
    expect(splitClipIds(8)).toEqual([]);
    expect(splitClipIds(12)).toEqual([]);
  });
});

function projectWithDrumsClipSelected(): Project {
  return {
    ...DEMO_PROJECT,
    selection: {
      ...DEMO_PROJECT.selection,
      clipIds: ["clip-drums-drop1"],
      trackIds: ["trk-drums"],
      noteIds: [],
    },
  };
}

describe("useArrangementClipCommands", () => {
  beforeEach(() => {
    dispatch = vi.fn();
    project = projectWithDrumsClipSelected();
    getCurrentBeat.mockReturnValue(40);
  });

  it("exposes canDelete false when every selected clip is locked", () => {
    project = {
      ...projectWithDrumsClipSelected(),
      tracks: DEMO_PROJECT.tracks.map((track) =>
        track.id === "trk-drums" && track.kind === "midi"
          ? {
              ...track,
              clips: track.clips.map((clip) =>
                clip.id === "clip-drums-drop1"
                  ? { ...clip, locked: true }
                  : clip,
              ),
            }
          : track,
      ) as Project["tracks"],
    };

    const { result } = renderHook(() => useArrangementClipCommands());

    expect(result.current.canDelete).toBe(false);

    act(() => {
      result.current.deleteClips();
    });

    expect(dispatch).not.toHaveBeenCalled();
  });

  it("deletes editable selected clips and trims selection", () => {
    const { result } = renderHook(() => useArrangementClipCommands());

    act(() => {
      result.current.deleteClips();
    });

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "COMMIT_PATCHES",
      }),
    );
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "SET_SELECTION",
        selection: expect.objectContaining({
          clipIds: [],
        }),
      }),
    );
  });

  it("splits at the playhead beat and selects the newly created clip ids", () => {
    const { result } = renderHook(() => useArrangementClipCommands());

    act(() => {
      result.current.split();
    });

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "COMMIT_PATCHES",
        patches: expect.arrayContaining([
          expect.objectContaining({ type: "addMidiClip" }),
        ]),
      }),
    );
    const selectionCall = dispatch.mock.calls.find(
      (call) => call[0]?.type === "SET_SELECTION",
    );
    expect(selectionCall?.[0]).toMatchObject({
      type: "SET_SELECTION",
      selection: expect.objectContaining({
        clipIds: expect.arrayContaining([expect.not.stringMatching(/^$/)]),
      }),
    });
  });

  it("handles meta+c to copy then meta+v to paste at the playhead", () => {
    getCurrentBeat.mockReturnValue(48);
    const { result } = renderHook(() => useArrangementClipCommands());

    act(() => {
      result.current.copy();
    });

    expect(result.current.canPaste).toBe(true);

    act(() => {
      result.current.paste();
    });

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "COMMIT_PATCHES",
      }),
    );
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "SET_SELECTION",
      }),
    );
  });

  it("forgets copied clips when a project opens, since their audio may be gone", () => {
    const { result, rerender } = renderHook(() => useArrangementClipCommands());
    act(() => result.current.copy());
    projectGeneration += 1;
    rerender();

    expect(result.current.canPaste).toBe(false);
    act(() => {
      result.current.paste();
    });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("runs delete from the arrangement keyboard shortcut", () => {
    renderHook(() => useArrangementClipCommands());

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Delete",
          bubbles: true,
        }),
      );
    });

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "COMMIT_PATCHES",
      }),
    );
  });
});
