import type { Bar } from "@composer/song/types";
import { barFromBeat } from "@composer/song/section-edit";
import { pointerXToContentPx, pxToBeat } from "./zoom";

export function barFromLaneClientX(
  clientX: number,
  laneRectLeft: number,
  beatsPerBar: number,
  pixelsPerBeat: number,
  lengthBars: Bar,
): Bar {
  const beat = pxToBeat(pointerXToContentPx(clientX, laneRectLeft), pixelsPerBeat);
  return barFromBeat(beat, beatsPerBar, lengthBars);
}
