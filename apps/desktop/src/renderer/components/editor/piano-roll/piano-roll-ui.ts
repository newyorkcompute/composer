import type { SnapMode } from "@/lib/editor/clip-edit";
import { isBlackKey, isCNote } from "@/lib/editor/piano-roll";
import { isPitchInScale } from "@/lib/music/scale";
import type { NoteName, ScaleName } from "@/lib/project";
import { cn } from "@/lib/utils";

export const PIANO_GESTURE_HELP =
  "Shift+wheel scrolls horizontally · Cmd/Ctrl+wheel zooms time · Option/Alt+wheel zooms pitch height";

/** Black, white, and C row classes, plus `is-in-scale` for pitches in the project key. */
export function pianoRollRowClassName(
  pitch: number,
  projectKey: NoteName,
  scale: ScaleName,
): string {
  return cn(
    isBlackKey(pitch) ? "is-black" : "is-white",
    isCNote(pitch) && "is-c-note",
    isPitchInScale(pitch, projectKey, scale) && "is-in-scale",
  );
}

export function snapModeLabel(mode: SnapMode): string {
  switch (mode) {
    case "bar":
      return "Bar";
    case "beat":
      return "Beat";
    case "quarter-beat":
      return "1/4";
    case "off":
      return "Off";
  }
}
