// @vitest-environment jsdom
import "../../test/setup-react";
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { MidiClip, Project } from "@/lib/project";
import { DEMO_PROJECT, createInitialStore } from "@/lib/project";
import { beatToPx } from "@/lib/editor/zoom";
import { sourceDurationForMidiClip } from "@/lib/project";
import { usePianoRollClipContext } from "./usePianoRollClipContext";

const testClip: MidiClip = {
  id: "clip-test",
  trackId: "trk-lead",
  name: "Test",
  startBeat: 0,
  durationBeats: 4,
  locked: false,
  notes: [
    { id: "note-1", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 80 },
  ],
};

function mountGridScroll() {
  const gridScroll = document.createElement("div");
  Object.defineProperty(gridScroll, "clientWidth", { value: 320, configurable: true });
  Object.defineProperty(gridScroll, "clientHeight", { value: 200, configurable: true });
  Object.defineProperty(gridScroll, "scrollLeft", { value: 0, writable: true, configurable: true });
  Object.defineProperty(gridScroll, "scrollTop", { value: 0, writable: true, configurable: true });
  document.body.appendChild(gridScroll);
  return { current: gridScroll };
}

function projectWithSelectedClip(): Project {
  return {
    ...DEMO_PROJECT,
    tracks: DEMO_PROJECT.tracks.map((track) =>
      track.kind === "midi" && track.id === "trk-lead"
        ? { ...track, clips: [testClip] }
        : track,
    ),
    selection: {
      ...DEMO_PROJECT.selection,
      clipIds: [testClip.id],
      noteIds: ["note-1"],
    },
  };
}

describe("usePianoRollClipContext", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it("returns clip metrics and editable note context for a selected MIDI clip", () => {
    const project = projectWithSelectedClip();
    const store = createInitialStore(project);
    const gridScrollRef = mountGridScroll();
    const pixelsPerBeat = 24;

    const { result } = renderHook(() =>
      usePianoRollClipContext({
        project,
        store,
        pixelsPerBeat,
        rowHeight: 13,
        collapsed: false,
        gridScrollRef,
        velocityDraft: null,
        marqueePreviewNoteIds: null,
        draggingNoteIds: null,
        snapMode: "beat",
      }),
    );

    const duration = sourceDurationForMidiClip(testClip);

    expect(result.current.selectedClip).toEqual(testClip);
    expect(result.current.trackId).toBe("trk-lead");
    expect(result.current.isDisabled).toBe(false);
    expect(result.current.isNotesEditable).toBe(true);
    expect(result.current.selectedSourceDuration).toBe(duration);
    expect(result.current.clipPixelWidth).toBe(beatToPx(duration, pixelsPerBeat));
    expect(result.current.selectedClipNoteIds).toEqual(["note-1"]);
    expect(result.current.editableSelectedCount).toBe(1);
    expect(result.current.selectedClipNotes).toEqual([testClip.notes[0]]);
    expect(result.current.displayNotes).toEqual(testClip.notes);
    expect(result.current.canQuantizeSelectedNotes).toBe(true);
  });

  it("returns empty editable context when no clip is selected", () => {
    const project: Project = {
      ...DEMO_PROJECT,
      selection: {
        ...DEMO_PROJECT.selection,
        clipIds: [],
        noteIds: [],
      },
    };
    const store = createInitialStore(project);
    const gridScrollRef = mountGridScroll();

    const { result } = renderHook(() =>
      usePianoRollClipContext({
        project,
        store,
        pixelsPerBeat: 24,
        rowHeight: 13,
        collapsed: false,
        gridScrollRef,
        velocityDraft: null,
        marqueePreviewNoteIds: null,
        draggingNoteIds: null,
        snapMode: "beat",
      }),
    );

    expect(result.current.selectedClip).toBeNull();
    expect(result.current.trackId).toBeNull();
    expect(result.current.isDisabled).toBe(true);
    expect(result.current.isNotesEditable).toBe(false);
    expect(result.current.selectedSourceDuration).toBe(0);
    expect(result.current.clipPixelWidth).toBe(0);
    expect(result.current.selectedClipNoteIds).toEqual([]);
    expect(result.current.editableSelectedCount).toBe(0);
    expect(result.current.displayNotes).toEqual([]);
    expect(result.current.rulerTicks).toEqual([]);
  });
});