import type { NoteName, ScaleName } from "@/lib/project/types";
import { SCALE_NAMES } from "@/lib/project/types";

export const SCALE_LABELS: Record<ScaleName, string> = {
  major: "Major",
  naturalMinor: "Natural Minor",
  dorian: "Dorian",
  mixolydian: "Mixolydian",
  phrygian: "Phrygian",
  lydian: "Lydian",
  locrian: "Locrian",
  harmonicMinor: "Harmonic Minor",
  melodicMinor: "Melodic Minor",
};

export function scaleLabel(scale: ScaleName): string {
  return SCALE_LABELS[scale];
}

export function compactScaleLabel(key: NoteName, scale: ScaleName): string {
  if (scale === "major") return key;
  if (scale === "naturalMinor") return `${key}m`;
  return `${key} ${SCALE_LABELS[scale]}`;
}

export { SCALE_NAMES };
