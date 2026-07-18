import { describe, expect, it } from "vitest";
import {
  barRangeToCycleRange,
  createDefaultCycleRange,
  cycleRangeToBarRange,
} from "./cycle-range-edit";
import {
  barRangeFromCycleMirror,
  nextCycleRangeFromSelectionBarRange,
} from "./scope-range-sync";

const BEATS_PER_BAR = 4;

describe("scope range sync paths", () => {
  it("null cycle does not imply clearing barRange", () => {
    expect(barRangeFromCycleMirror(null, BEATS_PER_BAR)).toBeUndefined();
  });

  it("section select mirrors barRange into cycle beats", () => {
    const barRange = { startBar: 8, endBar: 16 };
    const cycle = barRangeToCycleRange(barRange, BEATS_PER_BAR);
    expect(cycle).toEqual({ startBeat: 32, endBeat: 64 });
    expect(cycleRangeToBarRange(cycle, BEATS_PER_BAR)).toEqual(barRange);
  });

  it("cycle resize mirrors covering bars into selection", () => {
    const cycle = { startBeat: 9, endBeat: 23 };
    expect(cycleRangeToBarRange(cycle, BEATS_PER_BAR)).toEqual({
      startBar: 2,
      endBar: 6,
    });
    expect(barRangeFromCycleMirror(cycle, BEATS_PER_BAR)).toEqual({
      startBar: 2,
      endBar: 6,
    });
  });

  it("empty lane click mirrors 4-bar scope into cycle", () => {
    const bar = 3;
    const barRange = { startBar: bar, endBar: bar + 4 };
    expect(barRangeToCycleRange(barRange, BEATS_PER_BAR)).toEqual({
      startBeat: 12,
      endBeat: 28,
    });
  });

  it("enable default seeds cycle and covering barRange from playhead", () => {
    const cycle = createDefaultCycleRange(8, {
      beatsPerBar: BEATS_PER_BAR,
      projectEndBeat: 64,
      snapMode: "quarter-beat",
    });
    expect(cycle).toEqual({ startBeat: 8, endBeat: 24 });
    expect(cycleRangeToBarRange(cycle, BEATS_PER_BAR)).toEqual({
      startBar: 2,
      endBar: 6,
    });
  });
});

describe("barRange → cycleRange guard", () => {
  it("barRange null clears cycle when enabled", () => {
    const staleCycle = { startBeat: 32, endBeat: 64 };
    expect(
      nextCycleRangeFromSelectionBarRange(null, staleCycle, BEATS_PER_BAR, true),
    ).toBeNull();
  });

  it("disabled selection change preserves existing cycle range", () => {
    const cycle = { startBeat: 32, endBeat: 64 };
    const unrelatedBarRange = { startBar: 1, endBar: 5 };
    expect(
      nextCycleRangeFromSelectionBarRange(
        unrelatedBarRange,
        cycle,
        BEATS_PER_BAR,
        false,
      ),
    ).toBeUndefined();
  });

  it("disabled null selection does not clear cycle", () => {
    const cycle = { startBeat: 32, endBeat: 64 };
    expect(
      nextCycleRangeFromSelectionBarRange(null, cycle, BEATS_PER_BAR, false),
    ).toBeUndefined();
  });

  it("enabled selection still updates cycle when covering bars are stale", () => {
    const staleCycle = { startBeat: 32, endBeat: 64 }; // bars 8–16
    const resizedBarRange = { startBar: 8, endBar: 20 };
    expect(
      nextCycleRangeFromSelectionBarRange(
        resizedBarRange,
        staleCycle,
        BEATS_PER_BAR,
        true,
      ),
    ).toEqual({
      startBeat: 32,
      endBeat: 80,
    });
  });

  it("re-enabling does not replace cycle from current selection", () => {
    const preservedCycle = { startBeat: 9, endBeat: 23 };
    const currentSelection = { startBar: 10, endBar: 20 };
    expect(
      nextCycleRangeFromSelectionBarRange(
        currentSelection,
        preservedCycle,
        BEATS_PER_BAR,
        false,
      ),
    ).toBeUndefined();
  });

  it("mid-bar cycle preserved when covering bars still match", () => {
    const midBarCycle = { startBeat: 9, endBeat: 23 }; // covering bars 2–6
    const barRange = { startBar: 2, endBar: 6 };
    expect(
      nextCycleRangeFromSelectionBarRange(barRange, midBarCycle, BEATS_PER_BAR, true),
    ).toBe(midBarCycle);
  });
});
