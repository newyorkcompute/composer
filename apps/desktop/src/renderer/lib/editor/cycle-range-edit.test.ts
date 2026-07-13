import { describe, expect, it } from "vitest";
import {
  clampCycleRange,
  createDefaultCycleRange,
  cycleRangeLength,
  minCycleBeats,
  moveCycleRange,
  reconcileCycleRangeForProjectChange,
  resizeCycleRangeEnd,
  resizeCycleRangeStart,
  snapBeatForMode,
} from "./cycle-range-edit";

const context = {
  beatsPerBar: 4,
  projectEndBeat: 64,
  snapMode: "quarter-beat" as const,
};

describe("cycle-range-edit", () => {
  it("creates a four-bar default range at the playhead", () => {
    expect(createDefaultCycleRange(8, context)).toEqual({
      startBeat: 8,
      endBeat: 24,
    });
  });

  it("clamps a default range that would extend past the project end", () => {
    expect(createDefaultCycleRange(56, context)).toEqual({
      startBeat: 48,
      endBeat: 64,
    });
  });

  it("clamps a default range at the start of the project", () => {
    expect(createDefaultCycleRange(-4, context)).toEqual({
      startBeat: 0,
      endBeat: 16,
    });
  });

  it("enforces a sensible minimum range on very short projects", () => {
    const short = createDefaultCycleRange(1, {
      ...context,
      projectEndBeat: 2,
    });

    expect(cycleRangeLength(short)).toBeGreaterThanOrEqual(minCycleBeats("quarter-beat", 4));
    expect(short.endBeat).toBeLessThanOrEqual(2);
  });

  it("snaps default range edges to the active snap mode", () => {
    const snapped = createDefaultCycleRange(8.12, {
      ...context,
      snapMode: "beat",
    });

    expect(snapped.startBeat).toBe(8);
    expect(snapped.endBeat).toBe(24);
  });

  it("resizes the start edge with snapping and a minimum length", () => {
    const range = { startBeat: 16, endBeat: 32 };

    expect(resizeCycleRangeStart(range, 12.2, context)).toEqual({
      startBeat: 12.25,
      endBeat: 32,
    });
    expect(resizeCycleRangeStart(range, 31, context)).toEqual({
      startBeat: 31,
      endBeat: 32,
    });
  });

  it("resizes the end edge with snapping and project clamping", () => {
    const range = { startBeat: 16, endBeat: 32 };

    expect(resizeCycleRangeEnd(range, 40.1, context)).toEqual({
      startBeat: 16,
      endBeat: 40,
    });
    expect(resizeCycleRangeEnd(range, 999, context)).toEqual({
      startBeat: 16,
      endBeat: 64,
    });
    expect(resizeCycleRangeEnd(range, 16.1, context)).toEqual({
      startBeat: 16,
      endBeat: 16.25,
    });
  });

  it("moves the cycle body while preserving length", () => {
    const range = { startBeat: 8, endBeat: 24 };

    expect(moveCycleRange(range, 4, context)).toEqual({
      startBeat: 12,
      endBeat: 28,
    });
    expect(cycleRangeLength(moveCycleRange(range, 4, context))).toBe(16);
  });

  it("clamps body moves so the range stays inside the project", () => {
    const range = { startBeat: 48, endBeat: 64 };

    expect(moveCycleRange(range, 8, context)).toEqual({
      startBeat: 48,
      endBeat: 64,
    });
    expect(moveCycleRange(range, -16, context)).toEqual({
      startBeat: 32,
      endBeat: 48,
    });
  });

  it("snaps moves to bar boundaries when bar snap is active", () => {
    const range = { startBeat: 8, endBeat: 24 };
    const barContext = { ...context, snapMode: "beat" as const };

    expect(moveCycleRange(range, 1.9, barContext)).toEqual({
      startBeat: 10,
      endBeat: 26,
    });
    expect(snapBeatForMode(10.6, "bar", 4)).toBe(12);
  });

  it("leaves off-grid values untouched when snap is off", () => {
    const range = { startBeat: 8, endBeat: 24 };
    const offContext = { ...context, snapMode: "off" as const };

    expect(resizeCycleRangeStart(range, 9.37, offContext)).toEqual({
      startBeat: 9.37,
      endBeat: 24,
    });
  });

  it("repairs invalid ranges through clampCycleRange", () => {
    expect(
      clampCycleRange({ startBeat: 40, endBeat: 12 }, context),
    ).toEqual({
      startBeat: 40,
      endBeat: 40.25,
    });
  });

  it("resets cycle range when project identity changes", () => {
    const current = { startBeat: 8, endBeat: 24 };
    const result = reconcileCycleRangeForProjectChange(
      { projectId: "a", lengthBars: 16, beatsPerBar: 4 },
      { projectId: "b", lengthBars: 16, beatsPerBar: 4 },
      current,
      "quarter-beat",
    );

    expect(result).toEqual({ range: null, resetCycle: true });
  });

  it("clamps cycle range when project length shrinks", () => {
    const current = { startBeat: 48, endBeat: 64 };
    const result = reconcileCycleRangeForProjectChange(
      { projectId: "a", lengthBars: 16, beatsPerBar: 4 },
      { projectId: "a", lengthBars: 12, beatsPerBar: 4 },
      current,
      "quarter-beat",
    );

    expect(result.resetCycle).toBe(false);
    expect(result.range).toEqual({ startBeat: 47.75, endBeat: 48 });
  });

  it("clamps cycle range when time signature changes", () => {
    const current = { startBeat: 8, endBeat: 24 };
    const result = reconcileCycleRangeForProjectChange(
      { projectId: "a", lengthBars: 16, beatsPerBar: 4 },
      { projectId: "a", lengthBars: 16, beatsPerBar: 3 },
      current,
      "quarter-beat",
    );

    expect(result.resetCycle).toBe(false);
    expect(result.range?.endBeat).toBeLessThanOrEqual(48);
  });
});
