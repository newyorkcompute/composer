import type { BarRange } from "@composer/song";
import type { AudioReferenceConditioningTarget } from "./audio-reference-conditioning-preview";

export function resolveReferenceConditioningClipId(input: {
  explicitClipId?: string;
  boundTarget: AudioReferenceConditioningTarget | null;
  selectedClipIds: readonly string[];
}): string | undefined {
  if (input.explicitClipId) {
    return input.explicitClipId;
  }
  if (input.boundTarget?.clipId) {
    return input.boundTarget.clipId;
  }
  if (input.selectedClipIds.length === 1) {
    return input.selectedClipIds[0];
  }
  return undefined;
}

export function resolveReferenceConditioningBarRange(input: {
  explicitBarRange?: BarRange;
  boundTarget: AudioReferenceConditioningTarget | null;
  referenceClipId: string;
  selectionBarRange: BarRange | null;
  fallbackBarRange: BarRange;
}): BarRange {
  if (input.explicitBarRange) {
    return input.explicitBarRange;
  }
  if (
    input.boundTarget &&
    input.boundTarget.clipId === input.referenceClipId
  ) {
    return input.boundTarget.barRange;
  }
  if (input.selectionBarRange) {
    return input.selectionBarRange;
  }
  return input.fallbackBarRange;
}
