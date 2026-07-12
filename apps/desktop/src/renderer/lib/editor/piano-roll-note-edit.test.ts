import { describe, expect, it } from "vitest";
import type { MidiNote } from "@/lib/project";
import {
  applyMoveEdit,
  applyNoteDragEdit,
  applyResizeEndEdit,
  applyResizeStartEdit,
  clampMoveDelta,
  clipBoundsFromClip,
  deleteSelectedNotes,
  getNoteAggregateBounds,
  getSelectedNotes,
  hasExceededDragThreshold,
  hitTestNoteEdge,
  isNoOpNoteEdit,
  MIN_NOTE_DURATION_BEATS,
  noteEndBeat,
  pointerDeltaToEditDeltas,
  snapBeat,
  snapBeatDelta,
  snapPitchDelta,
} from "./piano-roll-note-edit";

function note(
  id: string,
  pitch: number,
  startBeat: number,
  durationBeats: number,
): MidiNote {
  return { id, pitch, startBeat, durationBeats, velocity: 100 };
}

const clip = { startBeat: 32, durationBeats: 16 };
const bounds = clipBoundsFromClip(clip);

describe("piano-roll-note-edit helpers", () => {
  it("snaps beats and deltas to the piano grid", () => {
    expect(snapBeat(32.1)).toBe(32);
    expect(snapBeat(32.13)).toBe(32.25);
    expect(snapBeatDelta(0.37)).toBe(0.25);
    expect(snapBeatDelta(-0.37)).toBe(-0.25);
    expect(snapPitchDelta(1.6)).toBe(2);
    expect(snapPitchDelta(-0.4)).toBe(-0);
  });

  it("detects edge hit modes from pointer offset", () => {
    expect(hitTestNoteEdge(4, 40)).toBe("resize-start");
    expect(hitTestNoteEdge(36, 40)).toBe("resize-end");
    expect(hitTestNoteEdge(20, 40)).toBe("move");
    expect(hitTestNoteEdge(2, 6)).toBe("resize-start");
    expect(hitTestNoteEdge(5, 6)).toBe("resize-end");
  });

  it("computes aggregate bounds for selected notes", () => {
    const notes = [
      note("a", 60, 32, 1),
      note("b", 64, 34, 0.5),
      note("c", 36, 40, 1),
    ];
    expect(getSelectedNotes(notes, ["a", "b"])).toHaveLength(2);
    expect(getNoteAggregateBounds(getSelectedNotes(notes, ["a", "b"]))).toEqual({
      minStartBeat: 32,
      maxEndBeat: 34.5,
      minPitch: 60,
      maxPitch: 64,
    });
  });

  it("clamps multi-note move deltas to clip and pitch bounds", () => {
    const notes = [
      note("a", 60, 32, 1),
      note("b", 64, 34, 1),
    ];
    expect(
      clampMoveDelta(notes, ["a", "b"], -2, 0, bounds),
    ).toEqual({ beatDelta: 0, pitchDelta: 0 });
    expect(
      clampMoveDelta(notes, ["a", "b"], 20, 0, bounds),
    ).toEqual({ beatDelta: 13, pitchDelta: 0 });
    expect(
      clampMoveDelta(notes, ["a", "b"], 0, 70, bounds),
    ).toEqual({ beatDelta: 0, pitchDelta: 63 });
    expect(
      clampMoveDelta(notes, ["a", "b"], 0, -70, bounds),
    ).toEqual({ beatDelta: 0, pitchDelta: -60 });
  });

  it("preserves relative spacing when moving multiple notes", () => {
    const notes = [note("a", 60, 32, 1), note("b", 64, 34, 1)];
    const moved = applyMoveEdit(notes, ["a", "b"], { beatDelta: 2, pitchDelta: 2 });
    expect(moved[0]).toMatchObject({ startBeat: 34, pitch: 62 });
    expect(moved[1]).toMatchObject({ startBeat: 36, pitch: 66 });
    expect(moved[1].startBeat - moved[0].startBeat).toBe(2);
    expect(moved[1].pitch - moved[0].pitch).toBe(4);
  });

  it("trims note start while preserving the original end", () => {
    const original = note("a", 60, 34, 2);
    const trimmed = applyResizeStartEdit(original, 35.5, bounds);
    expect(trimmed.startBeat).toBe(35.5);
    expect(noteEndBeat(trimmed)).toBe(noteEndBeat(original));
    expect(trimmed.durationBeats).toBe(0.5);
  });

  it("clamps resize-start to clip start and minimum duration", () => {
    const original = note("a", 60, 33, 1);
    const atClipStart = applyResizeStartEdit(original, 20, bounds);
    expect(atClipStart.startBeat).toBe(32);
    expect(atClipStart.durationBeats).toBe(2);

    const minDuration = applyResizeStartEdit(original, 33.9, bounds);
    expect(minDuration.startBeat).toBe(33.75);
    expect(minDuration.durationBeats).toBe(MIN_NOTE_DURATION_BEATS);
  });

  it("extends and trims note end while preserving start", () => {
    const original = note("a", 60, 34, 1);
    const extended = applyResizeEndEdit(original, 36.5, bounds);
    expect(extended.startBeat).toBe(34);
    expect(noteEndBeat(extended)).toBe(36.5);
    expect(extended.durationBeats).toBe(2.5);
  });

  it("clamps resize-end to clip end and minimum duration", () => {
    const original = note("a", 60, 46, 1);
    const atClipEnd = applyResizeEndEdit(original, 60, bounds);
    expect(noteEndBeat(atClipEnd)).toBe(48);
    expect(atClipEnd.durationBeats).toBe(2);

    const minDuration = applyResizeEndEdit(original, 46.1, bounds);
    expect(noteEndBeat(minDuration)).toBe(46.25);
    expect(minDuration.durationBeats).toBe(MIN_NOTE_DURATION_BEATS);
  });

  it("applies move and resize edits through applyNoteDragEdit", () => {
    const notes = [note("a", 60, 34, 1), note("b", 64, 36, 1)];
    const moved = applyNoteDragEdit({
      notes,
      mode: "move",
      grabbedNoteId: "a",
      selectedIds: ["a", "b"],
      rawBeatDelta: 1,
      rawPitchDelta: 1,
      bounds,
    });
    expect(moved[0].startBeat).toBe(35);
    expect(moved[1].startBeat).toBe(37);

    const resizedStart = applyNoteDragEdit({
      notes,
      mode: "resize-start",
      grabbedNoteId: "a",
      selectedIds: ["a"],
      rawBeatDelta: 0.5,
      rawPitchDelta: 0,
      bounds,
    });
    expect(resizedStart[0].startBeat).toBe(34.5);
    expect(resizedStart[1]).toEqual(notes[1]);

    const resizedEnd = applyNoteDragEdit({
      notes,
      mode: "resize-end",
      grabbedNoteId: "b",
      selectedIds: ["b"],
      rawBeatDelta: -0.5,
      rawPitchDelta: 0,
      bounds,
    });
    expect(noteEndBeat(resizedEnd[1]!)).toBe(36.5);
  });

  it("detects no-op edits", () => {
    const notes = [note("a", 60, 34, 1)];
    const same = applyMoveEdit(notes, ["a"], { beatDelta: 0, pitchDelta: 0 });
    expect(isNoOpNoteEdit(notes, same)).toBe(true);
    const changed = applyMoveEdit(notes, ["a"], { beatDelta: 1, pitchDelta: 0 });
    expect(isNoOpNoteEdit(notes, changed)).toBe(false);
  });

  it("deletes only selected notes", () => {
    const notes = [note("a", 60, 34, 1), note("b", 64, 36, 1)];
    expect(deleteSelectedNotes(notes, ["a"]).map((n) => n.id)).toEqual(["b"]);
    expect(deleteSelectedNotes(notes, [])).toEqual(notes);
  });

  it("converts pointer deltas to beat and pitch deltas", () => {
    expect(
      pointerDeltaToEditDeltas({
        deltaXPx: 40,
        deltaYPx: -26,
        pixelsPerBeat: 40,
        rowHeight: 13,
      }),
    ).toEqual({ rawBeatDelta: 1, rawPitchDelta: 2 });
  });

  it("detects drag threshold crossings", () => {
    expect(hasExceededDragThreshold(2, 0)).toBe(false);
    expect(hasExceededDragThreshold(3, 0)).toBe(true);
    expect(hasExceededDragThreshold(0, -4)).toBe(true);
  });
});
