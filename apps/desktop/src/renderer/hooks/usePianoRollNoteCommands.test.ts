// @vitest-environment jsdom
import "../../test/setup-react";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { createElement, useReducer } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MidiClip, Project } from "@composer/song";
import { createInitialStore, DEMO_PROJECT, projectReducer } from "@composer/song";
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
    selectedNoteIds: ["note-a"],
    selectedClipNoteIds: ["note-a"],
    selectedSourceDuration: 4,
    selectedSourceBounds: { startBeat: 0, durationBeats: 4 },
    snapMode: "1/16" as const,
    snapBeats: 0.25,
    quantizeFeel: { strength: 1, swing: 0 },
    pixelsPerBeat: 24,
    rowHeight: 13,
    gridScrollRef: { current: null },
    gridContentRef: { current: null },
    suppressGridClickRef: { current: false },
    setVelocityDelta: vi.fn(),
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
      cancelable: true,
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

  it("shifts every selected note's velocity in one edit, keeping accents", () => {
    const dispatch = vi.fn();
    const setVelocityDelta = vi.fn();
    const clip = {
      ...testClip,
      notes: [testClip.notes[0]!, { ...testClip.notes[1]!, velocity: 60 }],
    };
    const { result } = renderHook(() =>
      usePianoRollNoteCommands(
        baseOptions({
          dispatch,
          setVelocityDelta,
          selectedClip: clip,
          selectedClipNoteIds: ["note-a", "note-b"],
        }),
      ),
    );

    act(() => {
      result.current.commitVelocityDelta(-10);
    });

    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith({
      type: "COMMIT_PATCHES",
      patches: [
        {
          type: "setMidiClipNotes",
          trackId: "trk-lead",
          clipId: "clip-1",
          notes: [
            { ...clip.notes[0], velocity: 80 },
            { ...clip.notes[1], velocity: 50 },
          ],
        },
      ],
    });
    expect(setVelocityDelta).toHaveBeenCalledWith(null);
  });

  it("does not dispatch when the velocity ends where it started", () => {
    const dispatch = vi.fn();
    const { result } = renderHook(() =>
      usePianoRollNoteCommands(baseOptions({ dispatch })),
    );

    act(() => {
      result.current.commitVelocityDelta(0);
    });

    expect(dispatch).not.toHaveBeenCalled();
  });

  it("quantizes with the chosen strength and swing in one edit", () => {
    const dispatch = vi.fn();
    const clip = {
      ...testClip,
      notes: [{ ...testClip.notes[0]!, startBeat: 0.5 }],
    };
    const { result } = renderHook(() =>
      usePianoRollNoteCommands(
        baseOptions({
          dispatch,
          selectedClip: clip,
          snapBeats: 0.5,
          quantizeFeel: { strength: 0.5, swing: 1 },
        }),
      ),
    );

    act(() => {
      result.current.handleQuantizeSelectedNotes();
    });

    expect(dispatch).toHaveBeenCalledTimes(1);
    const [{ patches }] = dispatch.mock.calls[0]!;
    // Half way from 0.5 to the swung off-beat at 2/3.
    expect(patches[0].notes[0].startBeat).toBeCloseTo(7 / 12);
  });

  it("ignores swing on a grid that can't swing", () => {
    const dispatch = vi.fn();
    const clip = {
      ...testClip,
      notes: [{ ...testClip.notes[0]!, startBeat: 0.3 }],
    };
    const { result } = renderHook(() =>
      usePianoRollNoteCommands(
        baseOptions({
          dispatch,
          selectedClip: clip,
          snapMode: "1/8T",
          snapBeats: 1 / 3,
          quantizeFeel: { strength: 1, swing: 1 },
        }),
      ),
    );

    act(() => {
      result.current.handleQuantizeSelectedNotes();
    });

    const [{ patches }] = dispatch.mock.calls[0]!;
    expect(patches[0].notes[0].startBeat).toBeCloseTo(1 / 3);
  });

  it("ignores copy shortcut when the key event was already default-prevented", () => {
    const dispatch = vi.fn();
    const gridContentRef: { current: HTMLDivElement | null } = { current: null };
    const { result } = renderHook(() =>
      usePianoRollNoteCommands(baseOptions({ dispatch, gridContentRef })),
    );

    mountGrid(gridContentRef);
    const copyEvent = copyKeyEvent();
    copyEvent.preventDefault();
    expect(copyEvent.defaultPrevented).toBe(true);

    act(() => {
      result.current.updateGridPointer(24, 65);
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
    const { result, rerender } = renderHook(
      ({ isNotesEditable }) =>
        usePianoRollNoteCommands(baseOptions({ dispatch, gridContentRef, isNotesEditable })),
      { initialProps: { isNotesEditable: false } },
    );

    mountGrid(gridContentRef);
    act(() => {
      window.dispatchEvent(copyKeyEvent());
    });

    // Pasting works again here, so only an empty clipboard can stop it.
    rerender({ isNotesEditable: true });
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

  describe("in a project", () => {
    /** Keeps edits in a real store, so undo can be checked. */
    function renderInProject(selectedNoteIds: readonly string[], clip: MidiClip = testClip) {
      const project: Project = {
        ...DEMO_PROJECT,
        tracks: DEMO_PROJECT.tracks.map((track) =>
          track.kind === "midi" && track.id === "trk-lead" ? { ...track, clips: [clip] } : track,
        ),
        selection: { ...DEMO_PROJECT.selection, clipIds: [clip.id], noteIds: selectedNoteIds },
      };
      const rendered = renderHook(() => {
        const [store, dispatch] = useReducer(projectReducer, {
          ...createInitialStore(),
          committed: project,
        });
        const { committed } = store;
        const track = committed.tracks.find(({ id }) => id === "trk-lead");
        const selectedClip = track?.kind === "midi" ? track.clips[0]! : null;
        const { noteIds } = committed.selection;
        const { handleGridClick } = usePianoRollNoteCommands(
          baseOptions({
            project: committed,
            dispatch,
            selectedClip,
            selectedNoteIds: noteIds,
            selectedClipNoteIds: [...noteIds],
          }),
        );
        return { store, dispatch, notes: selectedClip?.notes ?? [], noteIds, handleGridClick };
      });
      const press = (key: string, init: KeyboardEventInit = {}) => {
        const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
        act(() => void window.dispatchEvent(event));
        return event;
      };
      return { ...rendered, press };
    }

    it("adds one note for a double-click, even when the note snapped away from the pointer", () => {
      const { result } = renderInProject([], { ...testClip, notes: [] });
      const grid = () =>
        createElement("div", { "data-testid": "grid", onClick: result.current.handleGridClick });
      const { rerender } = render(grid());
      const click = () =>
        fireEvent.click(screen.getByTestId("grid"), { clientX: 22, clientY: 65 });

      click();
      expect(result.current.notes).toHaveLength(1);
      act(() =>
        result.current.dispatch({
          type: "SET_SELECTION",
          selection: { ...result.current.store.committed.selection, noteIds: [] },
        }),
      );
      rerender(grid());
      click();

      expect(result.current.notes).toHaveLength(1);
      expect(result.current.noteIds).toEqual([result.current.notes[0]!.id]);
    });

    it("selects every note without adding an undo step", () => {
      const { result, press } = renderInProject([]);
      const event = press("a", { metaKey: true });
      expect(event.defaultPrevented).toBe(true);
      expect(result.current.noteIds).toEqual(["note-a", "note-b"]);
      expect(result.current.store.past).toHaveLength(0);
    });

    it("moves notes with the arrow keys, one undo step per press", () => {
      const { result, press } = renderInProject(["note-a"]);
      press("ArrowRight");
      press("ArrowUp", { shiftKey: true });
      expect(result.current.notes[0]).toMatchObject({ startBeat: 0.25, pitch: 72 });
      expect(result.current.notes[1]).toEqual(testClip.notes[1]);
      act(() => result.current.dispatch({ type: "UNDO" }));
      expect(result.current.notes[0]).toMatchObject({ startBeat: 0.25, pitch: 60 });
    });

    it("undoes everything a held key did at once", () => {
      const { result, press } = renderInProject(["note-a"]);
      press("ArrowUp");
      press("ArrowRight");
      press("ArrowRight", { repeat: true });
      press("ArrowRight", { repeat: true });
      expect(result.current.notes[0]).toMatchObject({ startBeat: 0.75, pitch: 61 });
      act(() => result.current.dispatch({ type: "UNDO" }));
      expect(result.current.notes[0]).toMatchObject({ startBeat: 0, pitch: 61 });
    });

    it("keeps another edit apart from a key held since before it", () => {
      const { result, press } = renderInProject(["note-a"]);
      press("ArrowRight");
      act(() =>
        result.current.dispatch({
          type: "COMMIT_PATCHES",
          patches: [
            {
              type: "setMidiClipNotes",
              trackId: "trk-lead",
              clipId: "clip-1",
              notes: [result.current.notes[0]!],
            },
          ],
        }),
      );
      press("ArrowRight", { repeat: true });
      expect(result.current.store.past).toHaveLength(3);
    });

    it("adds no undo step for a move that has no room", () => {
      const { result, press } = renderInProject(["note-a"]);
      press("ArrowLeft");
      expect(result.current.store.past).toHaveLength(0);
    });

    it("duplicates and selects the copies in one undo step", () => {
      const { result, press } = renderInProject(["note-a", "note-b"]);
      press("d", { ctrlKey: true });
      expect(result.current.notes.slice(2)).toMatchObject([
        { pitch: 60, startBeat: 2, durationBeats: 1, velocity: 90 },
        { pitch: 62, startBeat: 3, durationBeats: 1, velocity: 90 },
      ]);
      expect(result.current.noteIds).toEqual(result.current.notes.slice(2).map(({ id }) => id));
      act(() => result.current.dispatch({ type: "UNDO" }));
      expect(result.current.notes).toEqual(testClip.notes);
      expect(result.current.noteIds).toEqual(["note-a", "note-b"]);
    });
  });

  it("scrolls to notes that move out of view", () => {
    const scroller = document.createElement("div");
    Object.defineProperties(scroller, {
      clientWidth: { value: 200 },
      clientHeight: { value: 100 },
    });
    // Row 67 holds pitch 60 and is at the top of the view.
    scroller.scrollTop = 67 * 13;
    scroller.scrollTo = vi.fn();
    renderHook(() =>
      usePianoRollNoteCommands(baseOptions({ gridScrollRef: { current: scroller } })),
    );

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", shiftKey: true }));
    });

    expect(scroller.scrollTo).toHaveBeenCalledWith(0, 55 * 13 + 1);
  });
});
