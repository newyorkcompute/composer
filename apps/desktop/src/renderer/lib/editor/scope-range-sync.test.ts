import { describe, expect, it } from "vitest";
import {
  barRangeToCycleRange,
  createDefaultCycleRange,
  cycleRangeToBarRange,
} from "./cycle-range-edit";

const BEATS_PER_BAR = 4;

/** Mirror decision used by useScopeRangeSyncValue — undefined means "do not dispatch". */
function barRangeFromCycleMirror(
  cycleRange: { startBeat: number; endBeat: number } | null,
  beatsPerBar: number,
) {
  if (!cycleRange) return undefined;
  return cycleRangeToBarRange(cycleRange, beatsPerBar);
}

/** Bar→cycle decision used by useScopeRangeSyncValue's barRange watcher. */
function nextCycleFromBarRange(
  barRange: { startBar: number; endBar: number } | null,
  currentCycle: { startBeat: number; endBeat: number } | null,
  beatsPerBar: number,
) {
  if (!barRange) return null;
  if (
    currentCycle &&
    cycleRangeToBarRange(currentCycle, beatsPerBar).startBar === barRange.startBar &&
    cycleRangeToBarRange(currentCycle, beatsPerBar).endBar === barRange.endBar
  ) {
    return currentCycle;
  }
  return barRangeToCycleRange(barRange, beatsPerBar);
}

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
  it("barRange null clears cycle (section removal)", () => {
    const staleCycle = { startBeat: 32, endBeat: 64 };
    expect(nextCycleFromBarRange(null, staleCycle, BEATS_PER_BAR)).toBeNull();
  });

  it("section resize updates cycle when covering bars are stale", () => {
    const staleCycle = { startBeat: 32, endBeat: 64 }; // bars 8–16
    const resizedBarRange = { startBar: 8, endBar: 20 };
    expect(nextCycleFromBarRange(resizedBarRange, staleCycle, BEATS_PER_BAR)).toEqual({
      startBeat: 32,
      endBeat: 80,
    });
  });

  it("mid-bar cycle preserved when covering bars still match", () => {
    const midBarCycle = { startBeat: 9, endBeat: 23 }; // covering bars 2–6
    const barRange = { startBar: 2, endBar: 6 };
    expect(nextCycleFromBarRange(barRange, midBarCycle, BEATS_PER_BAR)).toBe(midBarCycle);
  });
});
