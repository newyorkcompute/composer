import type { MeterMap, TimeSignature } from "@composer/desktop/shared/tempo-meter-map";
import { barPositionAtBeat } from "@composer/desktop/shared/tempo-meter-map";
import { clampBeat, pointerXToContentPx, pxToBeat } from "./zoom";

export function formatTimeSignatureLabel(timeSignature: TimeSignature): string {
  return `${timeSignature.beatsPerBar}/${timeSignature.beatUnit}`;
}

export function beatFromLaneClientX(
  clientX: number,
  laneRectLeft: number,
  pixelsPerBeat: number,
  maxBeat: number,
): number {
  const beat = pxToBeat(pointerXToContentPx(clientX, laneRectLeft), pixelsPerBeat);
  return Math.round(clampBeat(beat, maxBeat));
}

export function barFromLaneBeat(meterMap: MeterMap, beat: number): number {
  return Math.max(0, Math.floor(barPositionAtBeat(meterMap, beat)));
}

export function parseTimeSignatureDraft(
  beatsPerBar: string,
  beatUnit: string,
): TimeSignature | null {
  const beats = Number.parseInt(beatsPerBar, 10);
  const unit = Number.parseInt(beatUnit, 10);
  if (
    !Number.isFinite(beats) ||
    !Number.isFinite(unit) ||
    beats < 1 ||
    beats > 32 ||
    unit < 1 ||
    unit > 32
  ) {
    return null;
  }
  return { beatsPerBar: beats, beatUnit: unit };
}

export function parseBpmDraft(value: string): number | null {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed)) return null;
  return parsed;
}