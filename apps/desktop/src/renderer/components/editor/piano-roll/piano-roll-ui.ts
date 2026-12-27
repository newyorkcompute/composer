import { isBlackKey, isCNote } from "@/lib/editor/piano-roll";
import { isPitchInScale } from "@/lib/music/scale";
import type { NoteName, ScaleName } from "@composer/song";
import { cn } from "@composer/ui/lib/utils";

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
