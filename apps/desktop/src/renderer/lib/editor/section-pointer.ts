import type { Bar, Project } from "@composer/song/types";
import { barFromBeat, sortedProjectSections } from "@composer/song/section-edit";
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

export function resolveSectionReorderTargetIndex(
  project: Project,
  clientX: number,
  laneRectLeft: number,
  pixelsPerBeat: number,
  beatsPerBar: number,
): number {
  const sorted = sortedProjectSections(project.sections);
  if (sorted.length === 0) return 0;

  const bar = barFromLaneClientX(
    clientX,
    laneRectLeft,
    beatsPerBar,
    pixelsPerBeat,
    project.lengthBars,
  );

  for (let index = 0; index < sorted.length; index += 1) {
    const section = sorted[index]!;
    const midpoint = (section.startBar + section.endBar) / 2;
    if (bar < midpoint) return index;
  }

  return sorted.length - 1;
}
