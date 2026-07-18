import {
  DEFAULT_PIXELS_PER_BEAT,
  DEFAULT_TRACK_ROW_HEIGHT,
} from "@/lib/editor/zoom";

export {
  DEFAULT_PIXELS_PER_BEAT as PIXELS_PER_BEAT,
  DEFAULT_TRACK_ROW_HEIGHT as TRACK_ROW_HEIGHT,
  DEFAULT_PIXELS_PER_BEAT,
  DEFAULT_TRACK_ROW_HEIGHT,
};

export const RULER_HEIGHT = 28;
export const SECTION_LANE_HEIGHT = 32;
export { TRACK_HEADER_DEFAULT_WIDTH as TRACK_HEADER_WIDTH } from "@/lib/editor/panel-resize";
export const PIANO_ROLL_HEIGHT = 200;

/** Static beat-to-pixel conversion for the piano roll (independent zoom). */
export function beatToPx(beat: number): number {
  return beat * DEFAULT_PIXELS_PER_BEAT;
}

/** Static pixel-to-beat conversion for the piano roll (independent zoom). */
export function pxToBeat(px: number): number {
  return px / DEFAULT_PIXELS_PER_BEAT;
}

export function barToPx(bar: number, beatsPerBar: number): number {
  return beatToPx(bar * beatsPerBar);
}

export const TRACK_COLORS: Record<string, string> = {
  midi: "var(--track-midi)",
  audio: "var(--track-audio)",
};

export const CLIP_COLORS = [
  "#3c8aff",
  "#66c800",
  "#b8a581",
  "#fea8cd",
  "#717886",
  "#ffd12f",
];
