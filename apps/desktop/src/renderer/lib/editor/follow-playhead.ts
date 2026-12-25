import type { PlaybackState } from "@/lib/audio/audio-engine-types";

export interface PlayheadSighting {
  state: PlaybackState;
  /** From the left edge of the scrolled content. */
  xPx: number;
}

interface View {
  scrollLeft: number;
  widthPx: number;
}

/** How far into the view the playhead lands after a jump. */
const LEAD_IN = 0.05;

function isInView({ xPx }: PlayheadSighting, { scrollLeft, widthPx }: View): boolean {
  return xPx >= scrollLeft && xPx <= scrollLeft + widthPx;
}

/**
 * Where to scroll so that the playhead stays in view, or null to stay put. The view turns
 * like a page when the playhead leaves it. Someone who scrolled away while the song plays
 * is left alone until the playhead is in view again, or playback starts anew.
 */
export function followPlayheadScrollLeft(
  previous: PlayheadSighting,
  current: PlayheadSighting,
  view: View,
): number | null {
  if (view.widthPx <= 0 || isInView(current, view)) return null;
  const hasStarted = previous.state === "stopped" && current.state === "playing";
  const wasMovedByHand =
    previous.state === "stopped" && current.state === "stopped" && previous.xPx !== current.xPx;
  if (!hasStarted && !wasMovedByHand && !isInView(previous, view)) return null;
  return Math.max(0, current.xPx - view.widthPx * LEAD_IN);
}
