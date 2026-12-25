import type { BarRange } from "@composer/song";

export function selectionBarRangesEqual(
  a: BarRange | null,
  b: BarRange | null,
): boolean {
  if (a === null || b === null) return a === b;
  return a.startBar === b.startBar && a.endBar === b.endBar;
}
