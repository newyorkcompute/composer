import { clampAutomationTargetValue } from "@composer/desktop/shared/automation-targets";
import type { TrackAutomationTargetV11 } from "@composer/desktop/shared/automation-targets";
import { getAutomationTargetSpec } from "@composer/desktop/shared/automation-targets";
import { pointerXToContentPx, pxToBeat } from "@/lib/editor/zoom";
import { snapBeatForMode, type SnapMode } from "@/lib/editor/clip-edit";

export function valueFromLaneY(
  clientY: number,
  laneTop: number,
  laneHeight: number,
  target: TrackAutomationTargetV11,
): number {
  const spec = getAutomationTargetSpec(target);
  if (!spec || laneHeight <= 0) return spec?.default ?? 0;
  const normalized = 1 - (clientY - laneTop) / laneHeight;
  const clamped = Math.min(1, Math.max(0, normalized));
  return clampAutomationTargetValue(target, spec.min + clamped * (spec.max - spec.min));
}

export function laneYFromValue(
  value: number,
  laneHeight: number,
  target: TrackAutomationTargetV11,
): number {
  const spec = getAutomationTargetSpec(target);
  if (!spec) return laneHeight / 2;
  const span = spec.max - spec.min;
  if (span <= 0) return laneHeight / 2;
  const clamped = clampAutomationTargetValue(target, value);
  const normalized = (clamped - spec.min) / span;
  return (1 - normalized) * laneHeight;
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
