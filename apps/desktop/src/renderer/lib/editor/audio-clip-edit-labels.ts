import type { SnapMode } from "./clip-edit";

export const GRID_SLICE_LABELS: Record<SnapMode, string> = {
  bar: "Slice every bar",
  beat: "Slice every beat",
  "quarter-beat": "Slice every 1/4 beat",
  off: "Slice on grid",
};

export function formatSemitones(semitones: number): string {
  return `${semitones > 0 ? "+" : ""}${semitones} st`;
}
