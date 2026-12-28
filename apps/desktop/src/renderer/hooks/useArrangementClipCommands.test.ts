// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Project, StoreAction } from "@composer/song";
import { DEMO_PROJECT, createInitialStore, projectReducer } from "@composer/song";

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
  useArrangementClipCommands,
} from "./useArrangementClipCommands";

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

const joinClips = vi.fn();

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

    const { result } = renderHook(() => useArrangementClipCommands(joinClips));

    expect(result.current.canDelete).toBe(false);

    act(() => {
      result.current.deleteClips();
    });

    expect(dispatch).not.toHaveBeenCalled();
  });

  it("deletes editable selected clips and trims selection", () => {
    const { result } = renderHook(() => useArrangementClipCommands(joinClips));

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
    const { result } = renderHook(() => useArrangementClipCommands(joinClips));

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
    const { result } = renderHook(() => useArrangementClipCommands(joinClips));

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
    const { result, rerender } = renderHook(() => useArrangementClipCommands(joinClips));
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
    renderHook(() => useArrangementClipCommands(joinClips));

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

  /** The song after what the hook dispatched, so that a test can follow several steps. */
  function useRealStore() {
    let store = createInitialStore(project);
    dispatch = vi.fn((action: StoreAction) => {
      store = projectReducer(store, action);
      project = store.committed;
    });
    return { undo: () => dispatch({ type: "UNDO" }) };
  }

  const drumClips = (): readonly { id: string; startBeat: number; durationBeats: number }[] =>
    project.tracks.find(({ id }) => id === "trk-drums")!.clips;
  const press = (key: string, init: KeyboardEventInit = {}) =>
    act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key, ...init })));

  it("selects every clip in the song", () => {
    useRealStore();
    renderHook(() => useArrangementClipCommands(joinClips));
    press("a", { metaKey: true });
    expect(project.selection.clipIds).toEqual(
      project.tracks.flatMap(({ clips }) => clips.map(({ id }) => id)),
    );
  });

  it("cuts a clip and pastes it at the playhead", () => {
    useRealStore();
    const { rerender } = renderHook(() => useArrangementClipCommands(joinClips));
    const count = drumClips().length;
    press("x", { metaKey: true });
    rerender();
    expect(drumClips()).toHaveLength(count - 1);
    getCurrentBeat.mockReturnValue(100);
    press("v", { metaKey: true });
    expect(drumClips().at(-1)?.startBeat).toBe(100);
  });

  it("makes the song longer when a copy does not fit", () => {
    useRealStore();
    const before = project.lengthBars;
    const { rerender } = renderHook(() => useArrangementClipCommands(joinClips));
    press("c", { metaKey: true });
    rerender();
    getCurrentBeat.mockReturnValue(before * 4 - 1);
    press("v", { metaKey: true });
    const end = drumClips().at(-1)!.startBeat + drumClips().at(-1)!.durationBeats;
    expect(end).toBeGreaterThan(before * 4);
    expect(project.lengthBars).toBe(Math.ceil(end / 4));
  });

  it("moves clips with the arrow keys, and undoes a held key in one step", () => {
    const { undo } = useRealStore();
    const { rerender } = renderHook(() => useArrangementClipCommands(joinClips));
    const start = () => drumClips().find(({ id }) => id === "clip-drums-drop1")!.startBeat;
    const before = start();
    press("ArrowRight");
    rerender();
    expect(start()).toBe(before + 1);
    press("ArrowRight", { repeat: true });
    rerender();
    expect(start()).toBe(before + 2);
    press("ArrowLeft", { shiftKey: true });
    rerender();
    expect(start()).toBe(before - 2);
    undo();
    expect(start()).toBe(before + 2);
    undo();
    expect(start()).toBe(before);
  });
});
