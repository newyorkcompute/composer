export const DEFAULT_PIXELS_PER_BEAT = 24;
export const DEFAULT_TRACK_ROW_HEIGHT = 56;

export const MIN_PIXELS_PER_BEAT = 8;
export const MAX_PIXELS_PER_BEAT = 64;
export const MIN_TRACK_ROW_HEIGHT = 36;
export const MAX_TRACK_ROW_HEIGHT = 96;

export function clampPixelsPerBeat(value: number): number {
  return Math.min(MAX_PIXELS_PER_BEAT, Math.max(MIN_PIXELS_PER_BEAT, value));
}

export function clampTrackRowHeight(value: number): number {
  return Math.min(MAX_TRACK_ROW_HEIGHT, Math.max(MIN_TRACK_ROW_HEIGHT, value));
}

export function beatToPx(beat: number, pixelsPerBeat: number): number {
  return beat * pixelsPerBeat;
}

export function pxToBeat(px: number, pixelsPerBeat: number): number {
  return px / pixelsPerBeat;
}

/**
 * Convert a pointer's viewport X coordinate to content pixels. A scrolled
 * element's bounding rect already includes its scroll offset.
 */
export function pointerXToContentPx(
  clientX: number,
  contentRectLeft: number,
): number {
  return clientX - contentRectLeft;
}

export function barToPx(
  bar: number,
  beatsPerBar: number,
  pixelsPerBeat: number,
): number {
  return beatToPx(bar * beatsPerBar, pixelsPerBeat);
}

export function zoomPercent(current: number, baseline: number): number {
  return Math.round((current / baseline) * 100);
}

export function stepZoom(
  current: number,
  direction: "in" | "out",
  min: number,
  max: number,
  factor = 1.12,
): number {
  const next =
    direction === "in" ? current * factor : current / factor;
  return Math.min(max, Math.max(min, next));
}

/** Keep the beat under the cursor fixed on screen when zooming horizontally. */
export function computeHorizontalZoomScroll(
  scrollLeft: number,
  cursorXInViewport: number,
  oldPixelsPerBeat: number,
  newPixelsPerBeat: number,
): number {
  const beatAtCursor = (scrollLeft + cursorXInViewport) / oldPixelsPerBeat;
  return Math.max(0, beatAtCursor * newPixelsPerBeat - cursorXInViewport);
}

/** Keep the row under the cursor fixed on screen when zooming track height. */
export function computeVerticalZoomScroll(
  scrollTop: number,
  cursorYInViewport: number,
  oldRowHeight: number,
  newRowHeight: number,
): number {
  const rowAtCursor = (scrollTop + cursorYInViewport) / oldRowHeight;
  return Math.max(0, rowAtCursor * newRowHeight - cursorYInViewport);
}

export function barGridBackground(beatsPerBar: number, pixelsPerBeat: number): string {
  const period = beatsPerBar * pixelsPerBeat;
  return `repeating-linear-gradient(90deg, transparent, transparent ${period - 1}px, var(--border-subtle) ${period - 1}px, var(--border-subtle) ${period}px)`;
}
