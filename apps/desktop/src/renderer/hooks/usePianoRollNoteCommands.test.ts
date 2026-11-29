// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MidiClip, Project } from "@/lib/project";
import { DEMO_PROJECT } from "@/lib/project";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import { usePianoRollNoteCommands } from "./usePianoRollNoteCommands";

const testClip: MidiClip = {
  id: "clip-1",
  trackId: "trk-lead",
  name: "Test",
  startBeat: 0,
  durationBeats: 4,
  locked: false,
  notes: [
    { id: "note-a", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 90 },
    { id: "note-b", pitch: 62, startBeat: 1, durationBeats: 1, velocity: 90 },
  ],
};

function baseOptions(overrides: Partial<Parameters<typeof usePianoRollNoteCommands>[0]> = {}) {
  return {
    project: {
      ...DEMO_PROJECT,
      selection: {
        ...DEMO_PROJECT.selection,
        clipIds: [testClip.id],
        noteIds: ["note-a"],
      },
    } as Project,
    dispatch: vi.fn(),
    selectedClip: testClip,
    trackId: "trk-lead",
    isNotesEditable: true,
    isPreviewClip: false,
    isLockedClip: false,
    selectedNoteIds: ["note-a"],
    selectedClipNoteIds: ["note-a"],
    selectedSourceDuration: 4,
    selectedSourceBounds: { startBeat: 0, durationBeats: 4 },
    snapBeats: 0.25,
    pixelsPerBeat: 24,
    rowHeight: 13,
    gridContentRef: { current: null },
    suppressGridClickRef: { current: false },
    velocityDraft: null,
    setVelocityDraft: vi.fn(),
    ...overrides,
  };
}

describe("usePianoRollNoteCommands", () => {
  beforeEach(() => {
    setActiveEditingSurface("piano-roll");
  });

  afterEach(() => {
    setActiveEditingSurface("arrangement");
  });

  it("commits delete patches and clears note selection for the selected notes", () => {
    const dispatch = vi.fn();
    const { result } = renderHook(() =>
      usePianoRollNoteCommands(baseOptions({ dispatch })),
    );

    act(() => {
      result.current.handleDeleteSelectedNotes();
    });

    expect(dispatch).toHaveBeenCalledWith({
      type: "COMMIT_PATCHES",
      patches: [
        {
          type: "setMidiClipNotes",
          trackId: "trk-lead",
          clipId: "clip-1",
          notes: [testClip.notes[1]],
        },
      ],
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_SELECTION",
      selection: expect.objectContaining({ noteIds: [] }),
    });
  });

  it("dispatches selection when choosing a note", () => {
    const dispatch = vi.fn();
    const { result } = renderHook(() =>
      usePianoRollNoteCommands(baseOptions({ dispatch, selectedNoteIds: [] })),
    );

    act(() => {
      result.current.handleNoteSelection("note-b", false);
    });

    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_SELECTION",
      selection: expect.objectContaining({ noteIds: ["note-b"] }),
    });
  });

  it("does not delete on keyboard when the clip is locked", () => {
    const dispatch = vi.fn();
    renderHook(() =>
      usePianoRollNoteCommands(
        baseOptions({
          dispatch,
          isLockedClip: true,
          isNotesEditable: false,
        }),
      ),
    );

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Delete",
          bubbles: true,
        }),
      );
    });

    expect(dispatch).not.toHaveBeenCalled();
  });

  it("does not delete when no notes are selected", () => {
    const dispatch = vi.fn();
    const { result } = renderHook(() =>
      usePianoRollNoteCommands(
        baseOptions({
          dispatch,
          selectedNoteIds: [],
          selectedClipNoteIds: [],
        }),
      ),
    );

    act(() => {
      result.current.handleDeleteSelectedNotes();
    });

    expect(dispatch).not.toHaveBeenCalled();
  });
});