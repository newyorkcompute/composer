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

  function mountGrid(
    gridContentRef: { current: HTMLDivElement | null },
    rect: Pick<DOMRect, "left" | "top" | "width" | "height"> = {
      left: 0,
      top: 0,
      width: 96,
      height: 130,
    },
  ) {
    const grid = document.createElement("div");
    grid.getBoundingClientRect = () => ({
      ...rect,
      right: rect.left + rect.width,
      bottom: rect.top + rect.height,
      x: rect.left,
      y: rect.top,
      toJSON: () => ({}),
    });
    document.body.appendChild(grid);
    gridContentRef.current = grid;
    return grid;
  }

  function copyKeyEvent() {
    return new KeyboardEvent("keydown", {
      key: "c",
      metaKey: true,
      bubbles: true,
    });
  }

  function pasteKeyEvent() {
    return new KeyboardEvent("keydown", {
      key: "v",
      metaKey: true,
      bubbles: true,
    });
  }

  it("pastes copied notes at the grid pointer via COMMIT_PATCHES", () => {
    const dispatch = vi.fn();
    const gridContentRef: { current: HTMLDivElement | null } = { current: null };
    const { result } = renderHook(() =>
      usePianoRollNoteCommands(baseOptions({ dispatch, gridContentRef })),
    );

    mountGrid(gridContentRef);
    act(() => {
      result.current.updateGridPointer(24, 65);
    });

    act(() => {
      window.dispatchEvent(copyKeyEvent());
    });

    act(() => {
      window.dispatchEvent(pasteKeyEvent());
    });

    const commitCall = dispatch.mock.calls.find(
      ([action]) => action.type === "COMMIT_PATCHES",
    );
    expect(commitCall).toBeDefined();
    const patch = commitCall![0].patches[0];
    expect(patch.notes).toHaveLength(3);
    const pastedNote = patch.notes.find(
      (note: { id: string }) => note.id !== "note-a" && note.id !== "note-b",
    );
    expect(pastedNote).toMatchObject({
      durationBeats: testClip.notes[0]!.durationBeats,
      velocity: testClip.notes[0]!.velocity,
    });

    const selectionCall = dispatch.mock.calls.find(
      ([action]) => action.type === "SET_SELECTION",
    );
    expect(selectionCall?.[0].selection.noteIds).toHaveLength(1);
  });

  it("does not commit patches when pasting with an empty clipboard", () => {
    const dispatch = vi.fn();
    const gridContentRef: { current: HTMLDivElement | null } = { current: null };
    const { result } = renderHook(() =>
      usePianoRollNoteCommands(baseOptions({ dispatch, gridContentRef })),
    );

    mountGrid(gridContentRef);
    act(() => {
      result.current.updateGridPointer(24, 65);
    });

    act(() => {
      window.dispatchEvent(pasteKeyEvent());
    });

    expect(
      dispatch.mock.calls.some(([action]) => action.type === "COMMIT_PATCHES"),
    ).toBe(false);
  });

  it("commits velocity changes for selected notes via commitVelocityDraft", () => {
    const dispatch = vi.fn();
    const setVelocityDraft = vi.fn();
    const { result } = renderHook(() =>
      usePianoRollNoteCommands(
        baseOptions({
          dispatch,
          velocityDraft: 40,
          setVelocityDraft,
        }),
      ),
    );

    act(() => {
      result.current.commitVelocityDraft();
    });

    expect(dispatch).toHaveBeenCalledWith({
      type: "COMMIT_PATCHES",
      patches: [
        {
          type: "setMidiClipNotes",
          trackId: "trk-lead",
          clipId: "clip-1",
          notes: [
            { ...testClip.notes[0], velocity: 40 },
            testClip.notes[1],
          ],
        },
      ],
    });
    expect(setVelocityDraft).toHaveBeenCalledWith(null);
  });

  it("does not dispatch when commitVelocityDraft matches existing velocity", () => {
    const dispatch = vi.fn();
    const { result } = renderHook(() =>
      usePianoRollNoteCommands(
        baseOptions({
          dispatch,
          velocityDraft: 90,
        }),
      ),
    );

    act(() => {
      result.current.commitVelocityDraft();
    });

    expect(dispatch).not.toHaveBeenCalled();
  });

  it("ignores copy shortcut when the key event was already default-prevented", () => {
    const dispatch = vi.fn();
    const gridContentRef: { current: HTMLDivElement | null } = { current: null };
    renderHook(() =>
      usePianoRollNoteCommands(baseOptions({ dispatch, gridContentRef })),
    );

    mountGrid(gridContentRef);
    const copyEvent = copyKeyEvent();
    copyEvent.preventDefault();

    act(() => {
      window.dispatchEvent(copyEvent);
      window.dispatchEvent(pasteKeyEvent());
    });

    expect(
      dispatch.mock.calls.some(([action]) => action.type === "COMMIT_PATCHES"),
    ).toBe(false);
  });

  it("ignores copy shortcut when notes are not editable", () => {
    const dispatch = vi.fn();
    const gridContentRef: { current: HTMLDivElement | null } = { current: null };
    const { result } = renderHook(() =>
      usePianoRollNoteCommands(
        baseOptions({
          dispatch,
          gridContentRef,
          isNotesEditable: false,
        }),
      ),
    );

    mountGrid(gridContentRef);
    act(() => {
      result.current.updateGridPointer(24, 65);
    });

    act(() => {
      window.dispatchEvent(copyKeyEvent());
      window.dispatchEvent(pasteKeyEvent());
    });

    expect(
      dispatch.mock.calls.some(([action]) => action.type === "COMMIT_PATCHES"),
    ).toBe(false);
  });
});