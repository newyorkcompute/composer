import type { BarRange } from "@composer/song";
import { cycleRangeToBarRange, type CycleBeatRange } from "./cycle-range-edit";

export function selectionBarRangesEqual(
  a: BarRange | null,
  b: BarRange | null,
): boolean {
  if (a === null || b === null) return a === b;
  return a.startBar === b.startBar && a.endBar === b.endBar;
}

/** Cycle→selection mirror: undefined means do not dispatch barRange. */
export function barRangeFromCycleMirror(
  cycleRange: CycleBeatRange | null,
  beatsPerBar: number,
): BarRange | undefined {
  if (!cycleRange) return undefined;
  return cycleRangeToBarRange(cycleRange, beatsPerBar);
}
