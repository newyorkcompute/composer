import type { BarRange } from "@/lib/project";
import {
  barRangeToCycleRange,
  cycleRangeToBarRange,
  type CycleBeatRange,
} from "./cycle-range-edit";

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

/**
 * Selection→cycle mirror used by the barRange watcher and setSelectionBarRange.
 * Returns undefined when cycle is disabled so the current cycle range is preserved.
 */
export function nextCycleRangeFromSelectionBarRange(
  barRange: BarRange | null,
  currentCycle: CycleBeatRange | null,
  beatsPerBar: number,
  cycleEnabled: boolean,
): CycleBeatRange | null | undefined {
  if (!cycleEnabled) {
    return undefined;
  }

  if (!barRange) {
    return null;
  }

  if (
    currentCycle &&
    selectionBarRangesEqual(cycleRangeToBarRange(currentCycle, beatsPerBar), barRange)
  ) {
    return currentCycle;
  }

  return barRangeToCycleRange(barRange, beatsPerBar);
}
