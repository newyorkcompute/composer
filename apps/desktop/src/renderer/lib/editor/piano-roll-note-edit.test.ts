import { describe, expect, it } from "vitest";
import type { MidiNote } from "@composer/song";
import {
  applyMarqueeSelection,
  applyMoveEdit,
  applyNoteDragEdit,
  buildNoteDragPreviewAtClient,
  applyResizeEndEdit,
  applyResizeStartEdit,
  buildPastedNotes,
  clampMoveDelta,
  clampVelocityDelta,
  clipBoundsFromClip,
  deleteSelectedNotes,
  getNoteAggregateBounds,
  getNotesInMarquee,
  getSelectedNotes,
  gridContentPointToSnappedBeatPitch,
  hasExceededDragThreshold,
  hitTestNoteEdge,
  isNoOpNoteEdit,
  MIN_NOTE_DURATION_BEATS,
  newNoteDurationBeats,
  normalizeContentRect,
  normalizeNotesForClipboard,
  noteEndBeat,
  noteToVisualRect,
  pointerDeltaToEditDeltas,
  quantizeSelectedNotes,
  rectsIntersect,
  setSelectedNotesVelocity,
  shiftSelectedNotesVelocity,
  snapBeat,
  snapBeatDelta,
  snapBeatWithSwing,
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
    expect(snapBeat(32.6, 1)).toBe(33);
    expect(snapBeatDelta(0.37, null)).toBe(0.37);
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

  it("builds drag preview from pointer client coordinates", () => {
    const notes = [note("a", 60, 34, 1), note("b", 64, 36, 1)];
    const moved = buildNoteDragPreviewAtClient({
      startNotes: notes,
      mode: "move",
      grabbedNoteId: "a",
      selectedIds: ["a", "b"],
      startClientX: 100,
      startClientY: 200,
      clientX: 140,
      clientY: 174,
      pixelsPerBeat: 40,
      rowHeight: 13,
      bounds,
    });
    expect(moved[0]?.startBeat).toBe(35);
    expect(moved[1]?.startBeat).toBe(37);
    expect(moved[0]?.pitch).toBe(62);
    expect(moved[1]?.pitch).toBe(66);

    const resizedEnd = buildNoteDragPreviewAtClient({
      startNotes: notes,
      mode: "resize-end",
      grabbedNoteId: "b",
      selectedIds: ["b"],
      startClientX: 100,
      startClientY: 200,
      clientX: 80,
      clientY: 200,
      pixelsPerBeat: 40,
      rowHeight: 13,
      bounds,
    });
    expect(noteEndBeat(resizedEnd[1]!)).toBe(36.5);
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

  it("sets selected note velocity and clamps to midi range", () => {
    const notes = [note("a", 60, 34, 1), note("b", 64, 36, 1)];
    const loud = setSelectedNotesVelocity(notes, ["a"], 140);
    expect(loud[0]?.velocity).toBe(127);
    expect(loud[1]?.velocity).toBe(100);

    const quiet = setSelectedNotesVelocity(notes, ["a", "b"], -5);
    expect(quiet.map((entry) => entry.velocity)).toEqual([1, 1]);
  });

  it("quantizes selected note starts and preserves duration and velocity", () => {
    const notes = [
      { ...note("a", 60, 32.4, 1), velocity: 90 },
      { ...note("b", 64, 33.6, 0.5), velocity: 80 },
      { ...note("c", 67, 34.1, 1), velocity: 70 },
    ];
    const quantized = quantizeSelectedNotes(notes, ["a", "b"], 1, bounds);

    expect(quantized[0]).toMatchObject({
      startBeat: 32,
      durationBeats: 1,
      velocity: 90,
    });
    expect(quantized[1]).toMatchObject({
      startBeat: 34,
      durationBeats: 0.5,
      velocity: 80,
    });
    expect(quantized[2]).toEqual(notes[2]);
  });

  it("quantizes selected notes to bar and quarter-beat grids", () => {
    const notes = [note("a", 60, 34.37, 1), note("b", 64, 38.62, 1)];
    const quarter = quantizeSelectedNotes(notes, ["a", "b"], 0.25, bounds);
    expect(quarter.map((entry) => entry.startBeat)).toEqual([34.25, 38.5]);

    const bar = quantizeSelectedNotes(notes, ["a", "b"], 4, bounds);
    expect(bar.map((entry) => entry.startBeat)).toEqual([36, 40]);
  });

  it("leaves quantize unchanged when snap is off or selection is empty", () => {
    const notes = [note("a", 60, 34.37, 1)];
    expect(quantizeSelectedNotes(notes, ["a"], null, bounds)).toEqual(notes);
    expect(quantizeSelectedNotes(notes, [], 1, bounds)).toEqual(notes);
  });

  it("clamps quantized starts so notes stay inside clip bounds", () => {
    const notes = [note("a", 60, 47.7, 1)];
    const quantized = quantizeSelectedNotes(notes, ["a"], 1, bounds);
    expect(quantized[0]?.startBeat).toBe(47);
    expect(noteEndBeat(quantized[0]!)).toBe(48);
  });

  it("shifts velocities together and stops before any accent flattens", () => {
    const notes = [
      { ...note("a", 60, 34, 1), velocity: 110 },
      { ...note("b", 64, 36, 1), velocity: 60 },
      { ...note("c", 67, 38, 1), velocity: 20 },
    ];
    const velocities = (delta: number) =>
      shiftSelectedNotesVelocity(notes, ["a", "b"], delta).map((entry) => entry.velocity);

    expect(velocities(10)).toEqual([120, 70, 20]);
    expect(velocities(50)).toEqual([127, 77, 20]);
    expect(velocities(-100)).toEqual([51, 1, 20]);
    expect(clampVelocityDelta([], 10)).toBe(0);
  });

  it("moves notes part of the way at a lower quantize strength", () => {
    const notes = [note("a", 60, 32.1, 1), note("b", 64, 33.9, 1)];
    const quantized = quantizeSelectedNotes(notes, ["a", "b"], 1, bounds, {
      strength: 0.5,
      swing: 0,
    });
    expect(quantized[0]!.startBeat).toBeCloseTo(32.05);
    expect(quantized[1]!.startBeat).toBeCloseTo(33.95);
  });

  it("pushes only the off-beats late when swinging", () => {
    const swung = [32.05, 32.5, 33, 33.45].map((beat) => snapBeatWithSwing(beat, 0.5, 1));
    expect(swung[0]).toBe(32);
    expect(swung[1]).toBeCloseTo(32 + 2 / 3);
    expect(swung[2]).toBe(33);
    expect(swung[3]).toBeCloseTo(33 + 2 / 3);
    expect(snapBeatWithSwing(32 + 2 / 3, 0.5, 1)).toBeCloseTo(32 + 2 / 3);
    expect(snapBeatWithSwing(32.95, 0.5, 1)).toBe(33);
  });

  it("quantizes to triplets and 1/32", () => {
    const notes = [note("a", 60, 32.36, 0.25)];
    expect(
      quantizeSelectedNotes(notes, ["a"], 1 / 3, bounds)[0]!.startBeat,
    ).toBeCloseTo(32 + 1 / 3);
    expect(quantizeSelectedNotes(notes, ["a"], 1 / 8, bounds)[0]!.startBeat).toBe(32.375);
  });

  it("adds and resizes notes as short as a fine grid's step", () => {
    expect(newNoteDurationBeats(4)).toBe(0.5);
    expect(newNoteDurationBeats(null)).toBe(0.5);
    expect(newNoteDurationBeats(1 / 3)).toBeCloseTo(1 / 3);
    expect(newNoteDurationBeats(1 / 8)).toBe(0.125);

    const short = note("a", 60, 34, 0.125);
    expect(applyResizeEndEdit(short, 34, bounds, 0.125).durationBeats).toBe(0.125);
    expect(applyResizeStartEdit(short, 34.125, bounds, 0.25)).toEqual(short);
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

  it("normalizes marquee rectangles and clamps to content bounds", () => {
    expect(normalizeContentRect(10, 20, 30, 5)).toEqual({
      left: 10,
      top: 5,
      right: 30,
      bottom: 20,
    });
    expect(
      normalizeContentRect(-5, 10, 400, 50, { width: 300, height: 200 }),
    ).toEqual({
      left: 0,
      top: 10,
      right: 300,
      bottom: 50,
    });
  });

  it("detects rectangle intersection for note hit testing", () => {
    const noteRect = noteToVisualRect({
      note: note("a", 60, 32, 1),
      clipStartBeat: 32,
      pixelsPerBeat: 40,
      rowHeight: 13,
    });
    expect(
      rectsIntersect(noteRect, { left: 0, top: 0, right: 5, bottom: 5 }),
    ).toBe(false);
    expect(
      rectsIntersect(noteRect, {
        left: noteRect.left,
        top: noteRect.top,
        right: noteRect.right,
        bottom: noteRect.bottom,
      }),
    ).toBe(true);
  });

  it("selects notes intersecting a marquee", () => {
    const notes = [
      note("a", 60, 32, 1),
      note("b", 64, 34, 1),
      note("c", 48, 40, 1),
    ];
    const marqueeIds = getNotesInMarquee({
      notes,
      marquee: { left: 0, top: 800, right: 120, bottom: 900 },
      clipStartBeat: 32,
      pixelsPerBeat: 40,
      rowHeight: 13,
    });
    expect(marqueeIds).toEqual(["a", "b"]);
  });

  it("merges marquee selection additively or replaces it", () => {
    expect(applyMarqueeSelection(["a"], ["b", "c"], false)).toEqual(["b", "c"]);
    expect(applyMarqueeSelection(["a"], ["b"], true)).toEqual(["a", "b"]);
    expect(applyMarqueeSelection(["a", "b"], ["b", "c"], true)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("normalizes copied notes without ids and preserves spacing", () => {
    const clipboard = normalizeNotesForClipboard([
      note("a", 64, 32, 1),
      note("b", 60, 34, 0.5),
    ]);
    expect(clipboard).toEqual({
      notes: [
        { beatOffset: 0, pitchOffset: 0, durationBeats: 1, velocity: 100 },
        { beatOffset: 2, pitchOffset: 4, durationBeats: 0.5, velocity: 100 },
      ],
    });
  });

  it("pastes clipboard notes at the pointer anchor with clamping", () => {
    const clipboard = normalizeNotesForClipboard([
      note("a", 64, 32, 1),
      note("b", 60, 34, 0.5),
    ]);
    expect(clipboard).not.toBeNull();

    const pasted = buildPastedNotes({
      clipboard: clipboard!,
      anchorBeat: 36,
      anchorPitch: 64,
      bounds,
    });
    expect(pasted).toEqual([
      {
        pitch: 64,
        startBeat: 36,
        durationBeats: 1,
        velocity: 100,
      },
      {
        pitch: 60,
        startBeat: 38,
        durationBeats: 0.5,
        velocity: 100,
      },
    ]);

    const clamped = buildPastedNotes({
      clipboard: clipboard!,
      anchorBeat: 47,
      anchorPitch: 64,
      bounds,
    });
    expect(clamped[0]?.startBeat).toBeGreaterThanOrEqual(32);
    expect(noteEndBeat(clamped[0]!)).toBeLessThanOrEqual(48);
    expect(noteEndBeat(clamped[1]!)).toBeLessThanOrEqual(48);
  });

  it("pastes notes longer than the clip from its start, and cuts them at its end", () => {
    const clipboard = normalizeNotesForClipboard([
      note("first", 64, 0, 1),
      note("across-end", 62, 14, 4),
      note("past-end", 60, 20, 1),
    ]);
    const pasted = buildPastedNotes({
      clipboard: clipboard!,
      anchorBeat: 40,
      anchorPitch: 64,
      bounds,
    });
    expect(pasted.map(({ startBeat, durationBeats }) => [startBeat, durationBeats])).toEqual([
      [32, 1],
      [46, 2],
    ]);
  });

  it("snaps grid pointer positions to beat and pitch", () => {
    expect(
      gridContentPointToSnappedBeatPitch({
        x: 40,
        y: 26,
        clipStartBeat: 32,
        clipDurationBeats: 16,
        pixelsPerBeat: 40,
        rowHeight: 13,
      }),
    ).toEqual({ beat: 33, pitch: 125 });
    expect(
      gridContentPointToSnappedBeatPitch({
        x: 26,
        y: 26,
        clipStartBeat: 32,
        clipDurationBeats: 16,
        pixelsPerBeat: 40,
        rowHeight: 13,
        snapBeats: null,
      }).beat,
    ).toBe(32.65);
  });
});
