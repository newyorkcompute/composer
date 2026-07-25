import type { SnapMode } from "@/lib/editor/clip-edit";

export const PIANO_GESTURE_HELP =
  "Shift+wheel scrolls horizontally · Cmd/Ctrl+wheel zooms time · Option/Alt+wheel zooms pitch height";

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
