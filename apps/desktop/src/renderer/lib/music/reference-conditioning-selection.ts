import {
  isReversedOrRepitched,
  type AudioClip,
  type BarRange,
} from "@/lib/project";
import {
  mapReferenceConditioningSelectionToSourceRangeMs,
  resolveReferenceConditioningBarRangeForClip,
} from "@composer/desktop/shared/music-reference-conditioning-range";
import { toInpaintClipContext } from "./inpaint-selection";

export function resolveReferenceConditioningTargetForClip(input: {
  clip: AudioClip;
  tempoBpm: number;
  beatsPerBar: number;
  selectionBarRange: BarRange | null;
}): { barRange: BarRange } | null {
  const clipContext = toInpaintClipContext(input.clip);
  const barRange = resolveReferenceConditioningBarRangeForClip(
    clipContext,
    input.beatsPerBar,
    input.selectionBarRange,
  );
  if (barRange.endBar <= barRange.startBar) {
    return null;
  }

  const mapped = mapReferenceConditioningSelectionToSourceRangeMs(clipContext, {
    tempoBpm: input.tempoBpm,
    beatsPerBar: input.beatsPerBar,
    barRange,
  });
  if (!mapped.ok) {
    return null;
  }

  return { barRange };
}

export function isReferenceConditioningEligibleClip(
  clip: AudioClip,
  isPreviewClip: boolean,
): boolean {
  return !isPreviewClip && !isReversedOrRepitched(clip);
}
