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

/** The index a dragged section gets when it is dropped here. */
export function resolveSectionReorderTargetIndex(
  project: Project,
  sectionId: string,
  clientX: number,
  laneRectLeft: number,
  pixelsPerBeat: number,
  beatsPerBar: number,
): number {
  const bar = barFromLaneClientX(
    clientX,
    laneRectLeft,
    beatsPerBar,
    pixelsPerBeat,
    project.lengthBars,
  );

  return sortedProjectSections(project.sections).filter(
    ({ id, startBar, endBar }) => id !== sectionId && bar >= (startBar + endBar) / 2,
  ).length;
}
