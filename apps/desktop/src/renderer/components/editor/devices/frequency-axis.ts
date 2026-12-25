import { hzToPosition } from "@/lib/editor/hz-scale";
import type { PlotLabel } from "@composer/ui";

/** The frequency lines and names that every plot of frequencies shares. */
export const HZ_COLUMNS = [50, 100, 200, 500, 1000, 2000, 5000, 10_000].map(hzToPosition);

export const HZ_LABELS: readonly PlotLabel[] = [
  { text: "100", x: hzToPosition(100), y: 100 },
  { text: "1k", x: hzToPosition(1000), y: 100 },
  { text: "10k", x: hzToPosition(10_000), y: 100, side: "left" },
];

/** A semitone. */
export const KEY_HZ_RATIO = 2 ** (1 / 12);
