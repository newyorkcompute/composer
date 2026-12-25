// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import type { MidiClip, StoreAction } from "@composer/song";
import { DEMO_PROJECT } from "@composer/song";
import { usePianoRollNoteDrag } from "./usePianoRollNoteDrag";

const clip: MidiClip = {
  id: "clip-1",
  trackId: "trk-lead",
  name: "Test",
  startBeat: 0,
  durationBeats: 4,
  locked: false,
  notes: ["a", "b", "c"].map((id, startBeat) => ({
    id,
    pitch: 60,
    startBeat,
    durationBeats: 1,
    velocity: 90,
  })),
};

it.each([
  ["adds a note", ["a", "b"], "c", true, ["a", "b", "c"]],
  ["takes a selected note out", ["a", "b"], "b", true, ["a"]],
  ["selects only the note on a plain click", ["a", "b"], "b", false, ["b"]],
])("%s", (_, before, clicked, metaKey, after) => {
  const noteDragRef = { current: null };
  const { result } = renderHook(() => {
    const [noteIds, setNoteIds] = useState<readonly string[]>(before);
    const drag = usePianoRollNoteDrag({
      noteDragRef,
      suppressGridClickRef: { current: false },
      setDraggingNoteIds: vi.fn(),
      selectedClip: clip,
      isPreviewClip: false,
      isLockedClip: false,
      selectedNoteIds: noteIds,
      project: DEMO_PROJECT,
      dispatch: (action: StoreAction) => {
        if (action.type === "SET_SELECTION") setNoteIds(action.selection.noteIds);
      },
      pixelsPerBeat: 24,
      rowHeight: 13,
      selectedSourceBounds: { startBeat: 0, durationBeats: 4 },
      snapBeats: null,
      addNotes: vi.fn(),
      commitClipNotes: vi.fn(),
      handleNoteSelection: (noteId, additive) =>
        setNoteIds((ids) => {
          if (!additive) return [noteId];
          return ids.includes(noteId) ? ids.filter((id) => id !== noteId) : [...ids, noteId];
        }),
      auditionNoteOn: vi.fn(),
      auditionNoteOff: vi.fn(),
    });
    return { noteIds, ...drag };
  });

  const target = document.createElement("button");
  act(() =>
    result.current.handleNotePointerDown(
      {
        button: 0,
        pointerId: 1,
        clientX: 12,
        clientY: 4,
        metaKey,
        ctrlKey: false,
        currentTarget: target,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
      } as unknown as React.PointerEvent<HTMLButtonElement>,
      clicked,
    ),
  );
  act(() => void window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1 })));
  expect(result.current.noteIds).toEqual(after);
});
