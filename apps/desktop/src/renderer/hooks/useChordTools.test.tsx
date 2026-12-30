// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { useReducer, useState } from "react";
import { expect, it, vi } from "vitest";
import {
  createInitialStore,
  DEMO_PROJECT,
  projectReducer,
  type MidiClip,
  type Project,
  type StoreAction,
} from "@composer/song";
import type { ChordEdits } from "./useArrangementSession";
import { useChordTools } from "./useChordTools";

vi.mock("./useArrangementSession", () => ({
  useArrangementSession: () => {
    const [chordEdits, setChordEdits] = useState<ChordEdits>({
      arpeggiate: { type: "arpeggiate", direction: "up", speed: "1/8", octaves: 1 },
      strum: { type: "strum", direction: "up", amount: 1 },
    });
    return { chordEdits, setChordEdits };
  },
}));

const clip: MidiClip = {
  id: "clip-1",
  trackId: "trk-chords",
  name: "Chords",
  startBeat: 0,
  durationBeats: 4,
  locked: false,
  notes: [60, 64, 67].map((pitch) => ({
    id: `n-${pitch}`,
    pitch,
    startBeat: 0,
    durationBeats: 1.5,
    velocity: 90,
  })),
};
const project: Project = {
  ...DEMO_PROJECT,
  tracks: DEMO_PROJECT.tracks.map((track) =>
    track.id === clip.trackId && track.kind === "midi" ? { ...track, clips: [clip] } : track,
  ),
  selection: { ...DEMO_PROJECT.selection, clipIds: [clip.id], noteIds: clip.notes.map(({ id }) => id) },
};

function useTools() {
  const [store, dispatch] = useReducer(projectReducer, project, createInitialStore);
  const { committed } = store;
  const track = committed.tracks.find(({ id }) => id === clip.trackId)!;
  const selectedClip = track.clips[0] as MidiClip;
  const tools = useChordTools({
    store,
    selectedClip,
    selectedClipNoteIds: committed.selection.noteIds,
    commitClipNotes: (notes, { joinsLastEdit }) =>
      dispatch({
        type: "COMMIT_PATCHES",
        joinsLastEdit,
        patches: [{ type: "setMidiClipNotes", trackId: track.id, clipId: clip.id, notes }],
      }),
    selectNotes: (noteIds) =>
      dispatch({ type: "SET_SELECTION", selection: { ...committed.selection, noteIds } }),
  });
  return { ...tools, dispatch: dispatch as (action: StoreAction) => void, store, selectedClip };
}

const render = () => {
  const { result } = renderHook(useTools);
  return {
    get: () => result.current,
    pitches: () => result.current.selectedClip.notes.map(({ pitch }) => pitch),
    undoSteps: () => result.current.store.past.length,
  };
};

it("tries other settings on the same chord, and one undo brings it back", () => {
  const { get, pitches, undoSteps } = render();
  act(() => get().start("arpeggiate"));
  expect(pitches()).toEqual([60, 64, 67]);
  expect(get().store.committed.selection.noteIds).toHaveLength(3);

  act(() => get().adjust({ ...get().edits.arpeggiate, direction: "down" }));
  act(() => get().adjust({ ...get().edits.arpeggiate, speed: "1/16" }));
  expect(pitches()).toEqual([67, 64, 60, 67, 64, 60]);
  expect(undoSteps()).toBe(1);

  act(() => get().dispatch({ type: "UNDO" }));
  expect(get().selectedClip.notes).toEqual(clip.notes);
  act(() => get().adjust({ ...get().edits.arpeggiate, direction: "up" }));
  expect(pitches()).toEqual([60, 64, 67, 60, 64, 67]);
});

it("changes the settings later as a step of its own", () => {
  const { get, pitches, undoSteps } = render();
  act(() => get().start("arpeggiate"));
  act(() => get().start("arpeggiate"));
  expect(undoSteps()).toBe(1);

  act(() => get().adjust({ ...get().edits.arpeggiate, direction: "down" }));
  expect(pitches()).toEqual([67, 64, 60]);
  expect(undoSteps()).toBe(2);
});

it.each([
  { edit: "with an undo step of its own", joinsLastEdit: false, steps: 3 },
  { edit: "that joined the last undo step", joinsLastEdit: true, steps: 2 },
])("undoes no edit made in between $edit", ({ joinsLastEdit, steps }) => {
  const { get, pitches, undoSteps } = render();
  act(() => get().start("arpeggiate"));
  act(() =>
    get().dispatch({
      type: "COMMIT_PATCHES",
      joinsLastEdit,
      patches: [{ type: "extendProject", lengthBars: 99 }],
    }),
  );
  act(() => get().adjust({ ...get().edits.arpeggiate, direction: "down" }));
  act(() => get().adjust({ ...get().edits.arpeggiate, speed: "1/16" }));
  expect(pitches()).toEqual([67, 64, 60, 67, 64, 60]);
  expect(undoSteps()).toBe(steps);

  act(() => get().dispatch({ type: "UNDO" }));
  expect(get().store.committed.lengthBars).toBe(99);
  expect(pitches()).toEqual([60, 64, 67]);
  expect(get().selectedClip.notes.map(({ startBeat }) => startBeat)).toEqual([0, 0.5, 1]);
});

it("keeps the settings of the notes when others would make too many", () => {
  const { get } = render();
  act(() =>
    get().dispatch({
      type: "COMMIT_PATCHES",
      patches: [
        {
          type: "setMidiClipNotes",
          trackId: clip.trackId,
          clipId: clip.id,
          notes: clip.notes.map((note) => ({ ...note, durationBeats: 1_600 })),
        },
      ],
    }),
  );
  act(() => get().start("arpeggiate"));
  act(() => get().adjust({ ...get().edits.arpeggiate, speed: "1/32" }));
  expect(get().selectedClip.notes).toHaveLength(3_200);
  expect(get().edits.arpeggiate.speed).toBe("1/8");
});

it("edits the notes as they are now once they changed", () => {
  const { get, pitches } = render();
  act(() => get().start("strum"));
  const [first, ...rest] = get().selectedClip.notes;
  act(() =>
    get().dispatch({
      type: "COMMIT_PATCHES",
      patches: [
        {
          type: "setMidiClipNotes",
          trackId: clip.trackId,
          clipId: clip.id,
          notes: [{ ...first, pitch: 59 }, ...rest],
        },
      ],
    }),
  );
  act(() => get().adjust({ ...get().edits.strum, amount: 0 }));
  expect(pitches()).toEqual([59, 64, 67]);
});

it("adds no undo step when nothing changes", () => {
  const { get, undoSteps } = render();
  act(() => get().adjust({ ...get().edits.strum, amount: 0 }));
  expect(undoSteps()).toBe(0);
});
