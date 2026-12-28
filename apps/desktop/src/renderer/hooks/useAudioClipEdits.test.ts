// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createEmptyAudioTrack,
  createEmptyMidiTrack,
  createInitialStore,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
  projectReducer,
  type AudioClip,
  type ProjectStore,
  type StoreAction,
} from "@composer/song";
import type { SnapMode } from "@composer/song/clip-edit";

const { hitCutBeats } = vi.hoisted(() => ({ hitCutBeats: vi.fn() }));
vi.mock("@/lib/editor/audio-clip-slice", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/editor/audio-clip-slice")>()),
  hitCutBeats,
}));

const { turnClipIntoNotes } = vi.hoisted(() => ({ turnClipIntoNotes: vi.fn() }));
vi.mock("@/lib/editor/clip-to-notes", () => ({ turnClipIntoNotes }));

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
    expect(result.current.status).toBe("Nothing to slice there");
    dispatch({ type: "SET_SELECTION", selection: { ...store.committed.selection, clipIds: ["b"] } });
    rerender();
    expect(result.current.status).toBeNull();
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

  it("changes a clip's volume in one undo step", () => {
    const before = store.committed.tracks;
    const { result } = renderHook(() => useAudioClipEdits());
    act(() => result.current.setGain("a", 0.5));
    expect(clips().map(({ gain }) => gain)).toEqual([0.5, 1, 1]);
    dispatch({ type: "UNDO" });
    expect(store.committed.tracks).toEqual(before);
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

  describe("turnIntoNotes", () => {
    const notesTrack = { ...createEmptyMidiTrack("a notes"), id: "notes" };
    let finish!: (track: typeof notesTrack | null) => void;

    beforeEach(() => {
      dispatch({ type: "ADD_AUDIO_TRACK", track: { ...createEmptyAudioTrack("Other"), id: "other" } });
      turnClipIntoNotes.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    });

    it("adds one track under the clip's, in one undo step", async () => {
      const before = store.committed.tracks;
      const { result, rerender } = renderHook(() => useAudioClipEdits());
      act(() => void result.current.turnIntoNotes("track", "a"));
      expect(result.current).toMatchObject({ isFindingNotes: true, status: "Finding the notes…" });
      await act(async () => finish(notesTrack));
      rerender();
      expect(store.committed.tracks.map(({ id }) => id)).toEqual(["track", "notes", "other"]);
      expect(store.committed.tracks[0]).toEqual(before[0]);
      expect(store.committed.selection.trackIds).toEqual(["notes"]);
      expect(result.current).toMatchObject({ isFindingNotes: false, status: null });
      dispatch({ type: "UNDO" });
      expect(store.committed.tracks).toEqual(before);
    });

    it("keeps what was selected in the meantime", async () => {
      const { result, rerender } = renderHook(() => useAudioClipEdits());
      act(() => void result.current.turnIntoNotes("track", "a"));
      dispatch({ type: "SET_SELECTION", selection: { ...store.committed.selection, clipIds: ["b"] } });
      rerender();
      await act(async () => finish(notesTrack));
      expect(store.committed.tracks).toHaveLength(3);
      expect(store.committed.selection.clipIds).toEqual(["b"]);
    });

    it("adds nothing when the clip was edited in the meantime", async () => {
      const { result, rerender } = renderHook(() => useAudioClipEdits());
      act(() => void result.current.turnIntoNotes("track", "a"));
      act(() => result.current.toggleReverse("a"));
      rerender();
      await act(async () => finish(notesTrack));
      expect(store.committed.tracks).toHaveLength(2);
      expect(result.current.status).toMatch(/Try again/);
    });

    it("says when there is no melody or the audio can't be read", async () => {
      const { result } = renderHook(() => useAudioClipEdits());
      act(() => void result.current.turnIntoNotes("track", "a"));
      await act(async () => finish(null));
      expect(result.current.status).toBe("No melody found in this clip");
      turnClipIntoNotes.mockRejectedValue(new Error("gone"));
      await act(() => result.current.turnIntoNotes("track", "a"));
      expect(result.current.status).toBe("Could not read this clip's audio");
      expect(store.committed.tracks).toHaveLength(2);
    });
  });
});
