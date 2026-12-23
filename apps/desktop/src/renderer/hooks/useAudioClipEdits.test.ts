// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createEmptyAudioTrack,
  createInitialStore,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
  projectReducer,
  type AudioClip,
  type ProjectStore,
  type StoreAction,
} from "@/lib/project";
import type { SnapMode } from "@/lib/editor/clip-edit";

const { hitCutBeats } = vi.hoisted(() => ({ hitCutBeats: vi.fn() }));
vi.mock("@/lib/editor/audio-clip-slice", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/editor/audio-clip-slice")>()),
  hitCutBeats,
}));

let store: ProjectStore;
let snapMode: SnapMode;
vi.mock("./useProjectStore", () => ({
  useProjectStore: () => ({ project: store.committed, store, dispatch }),
}));
vi.mock("./useArrangementSession", () => ({
  useArrangementSession: () => ({ snapMode }),
}));

import { useAudioClipEdits } from "./useAudioClipEdits";

function dispatch(action: StoreAction) {
  store = projectReducer(store, action);
}

function audioClip(id: string, startBeat: number): AudioClip {
  return {
    id,
    trackId: "track",
    name: id,
    startBeat,
    durationBeats: 4,
    assetPath: `assets/${id}.wav`,
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
  };
}

const clips = () => store.committed.tracks[0]!.clips as AudioClip[];

describe("useAudioClipEdits", () => {
  beforeEach(() => {
    snapMode = "beat";
    store = createInitialStore({
      ...DEMO_PROJECT,
      tracks: [
        {
          ...createEmptyAudioTrack("Audio"),
          id: "track",
          clips: [audioClip("a", 0), audioClip("b", 4), { ...audioClip("c", 8), locked: true }],
        },
      ],
      selection: { ...DEMO_PROJECT.selection, clipIds: ["a"], trackIds: ["track"] },
    });
  });

  it("slices on the grid in one undo step and selects one slice", () => {
    const before = store.committed.tracks;
    const { result } = renderHook(() => useAudioClipEdits());
    act(() => result.current.sliceOnGrid("a"));
    expect(clips().filter(({ name }) => name === "a")).toHaveLength(4);
    expect(store.committed.selection.clipIds).toEqual(["a"]);
    dispatch({ type: "UNDO" });
    expect(store.committed.tracks).toEqual(before);
  });

  it("slices at hits", async () => {
    hitCutBeats.mockResolvedValue([1.5]);
    const { result } = renderHook(() => useAudioClipEdits());
    await act(() => result.current.sliceAtHits("a"));
    expect(clips().filter(({ name }) => name === "a").map(({ startBeat }) => startBeat)).toEqual([0, 1.5]);
  });

  it("says so when there is nothing to slice, until something changes", async () => {
    hitCutBeats.mockResolvedValue([]);
    const { result, rerender } = renderHook(() => useAudioClipEdits());
    await act(() => result.current.sliceAtHits("a"));
    expect(result.current.problem).toBe("Nothing to slice there");
    dispatch({ type: "SET_SELECTION", selection: { ...store.committed.selection, clipIds: ["b"] } });
    rerender();
    expect(result.current.problem).toBeNull();
  });

  it("drops hits found for a clip that has changed since", async () => {
    let finish!: (cuts: number[]) => void;
    hitCutBeats.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { result, rerender } = renderHook(() => useAudioClipEdits());
    const slicing = result.current.sliceAtHits("a");
    act(() => result.current.toggleReverse("a"));
    rerender();
    await act(async () => {
      finish([1]);
      await slicing;
    });
    expect(clips()).toHaveLength(3);
  });

  it("edits the whole selection when the clip is part of it, but not locked clips", () => {
    dispatch({
      type: "SET_SELECTION",
      selection: { ...store.committed.selection, clipIds: ["a", "b", "c"] },
    });
    const { result } = renderHook(() => useAudioClipEdits());
    act(() => result.current.toggleReverse("b"));
    expect(clips().map(({ reversedFromBeats }) => reversedFromBeats)).toEqual([4, 4, undefined]);
  });

  it("limits the pitch and clears it at zero", () => {
    const { result, rerender } = renderHook(() => useAudioClipEdits());
    const shift = (semitones: number) => {
      act(() => result.current.shiftPitch("a", semitones));
      rerender();
      return clips()[0]!.pitchSemitones;
    };
    expect(shift(30)).toBe(24);
    expect(shift(-24)).toBeUndefined();
  });
});
