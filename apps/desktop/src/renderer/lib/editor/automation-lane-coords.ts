import {
  automationHeightToValue,
  automationValueToHeight,
  getAutomationTargetSpec,
  type TrackAutomationTarget,
} from "@composer/desktop/shared/automation-targets";
import { pointerXToContentPx, pxToBeat } from "@/lib/editor/zoom";
import { snapBeatForMode, type SnapMode } from "@/lib/editor/clip-edit";

export function valueFromLaneY(
  clientY: number,
  laneTop: number,
  laneHeight: number,
  target: TrackAutomationTarget,
): number {
  if (laneHeight <= 0) return getAutomationTargetSpec(target).default;
  return automationHeightToValue(target, 1 - (clientY - laneTop) / laneHeight);
}

export function laneYFromValue(
  value: number,
  laneHeight: number,
  target: TrackAutomationTarget,
): number {
  return (1 - automationValueToHeight(target, value)) * laneHeight;
}

/** Map pointer X to beat. `laneLeft` is getBoundingClientRect().left (scroll already applied). */
export function beatFromLanePointer(input: {
  clientX: number;
  laneLeft: number;
  pixelsPerBeat: number;
  snapMode: SnapMode;
  beatsPerBar: number;
  maxBeat: number;
}): number {
  const contentX = pointerXToContentPx(input.clientX, input.laneLeft);
  const beat = pxToBeat(contentX, input.pixelsPerBeat);
  return snapBeatForMode(Math.min(input.maxBeat, Math.max(0, beat)), input.snapMode, input.beatsPerBar);
}

export function beatFromLaneElementPointer(input: {
  event: { clientX: number };
  element: HTMLElement;
  pixelsPerBeat: number;
  snapMode: SnapMode;
  beatsPerBar: number;
  maxBeat: number;
}): number {
  const laneRect = input.element.getBoundingClientRect();
  return beatFromLanePointer({
    clientX: input.event.clientX,
    laneLeft: laneRect.left,
    pixelsPerBeat: input.pixelsPerBeat,
    snapMode: input.snapMode,
    beatsPerBar: input.beatsPerBar,
    maxBeat: input.maxBeat,
  });
}
