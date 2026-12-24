import type { AudioClip, MidiClip } from "@composer/song";
import { rowOfTrack, trackAtRow, type ArrangementRow } from "./arrangement-rows";

/** About as wide as the bar gets, so it can avoid covering another clip. */
const BAR_WIDTH_PX = 460;

/** Nearest first, and under the clip rather than above it. Further away it would look lost. */
const ROW_OFFSETS = [1, -1, 2, -2];

export interface ClipActionBarPlacement {
  /** The row that the bar sits right under or above. */
  row: number;
  side: "above" | "below";
}

/** Beside the clip, in the nearest row where the bar covers no other clip. */
export function clipActionBarPlacement(
  clip: MidiClip | AudioClip,
  rows: readonly ArrangementRow[],
  pixelsPerBeat: number,
): ClipActionBarPlacement {
  const clipRow = rowOfTrack(rows, clip.trackId);
  const endBeat = clip.startBeat + BAR_WIDTH_PX / pixelsPerBeat;
  const isFree = (row: number) =>
    row >= 0 &&
    !trackAtRow(rows, row)?.clips.some(
      (other) =>
        other.startBeat < endBeat &&
        other.startBeat + other.durationBeats > clip.startBeat,
    );
  const offset = ROW_OFFSETS.find((rowOffset) => isFree(clipRow + rowOffset)) ?? 1;
  return offset > 0
    ? { row: clipRow + offset - 1, side: "below" }
    : { row: clipRow + offset + 1, side: "above" };
}
