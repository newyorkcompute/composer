import type { AudioClip, MidiClip } from "@composer/song";
import { rowOfTrack, trackAtRow, type ArrangementRow } from "./arrangement-rows";

/** About as wide as the bar gets, so it can avoid covering another clip. */
const BAR_WIDTH_PX = 460;

/** Under the clip, unless that covers another clip and there is room above. */
export function clipActionBarSide(
  clip: MidiClip | AudioClip,
  rows: readonly ArrangementRow[],
  pixelsPerBeat: number,
): "above" | "below" {
  const clipRow = rowOfTrack(rows, clip.trackId);
  const endBeat = clip.startBeat + BAR_WIDTH_PX / pixelsPerBeat;
  const isFree = (row: number) =>
    !trackAtRow(rows, row)?.clips.some(
      (other) =>
        other.startBeat < endBeat &&
        other.startBeat + other.durationBeats > clip.startBeat,
    );
  if (isFree(clipRow + 1)) return "below";
  return clipRow > 0 && isFree(clipRow - 1) ? "above" : "below";
}
