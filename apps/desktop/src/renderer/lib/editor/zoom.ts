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

/** Clamp a beat position to the valid project range [0, maxBeat]. */
export function clampBeat(beat: number, maxBeat: number): number {
  if (maxBeat <= 0) return 0;
  return Math.min(Math.max(0, beat), maxBeat);
}

/** Map a viewport pointer X coordinate to a clamped seek beat. */
export function pointerToSeekBeat(
  clientX: number,
  contentRectLeft: number,
  pixelsPerBeat: number,
  maxBeat: number,
): number {
  const contentPx = pointerXToContentPx(clientX, contentRectLeft);
  return clampBeat(pxToBeat(contentPx, pixelsPerBeat), maxBeat);
}

export function formatSeekAriaValue(beat: number, beatsPerBar: number): string {
  const bar = Math.floor(beat / beatsPerBar) + 1;
  const beatInBar = Math.floor(beat % beatsPerBar) + 1;
  return `Bar ${bar}, beat ${beatInBar}`;
}

export function stepSeekBeat(
  currentBeat: number,
  direction: -1 | 1,
  beatsPerBar: number,
  maxBeat: number,
  step: "beat" | "bar" = "beat",
): number {
  const delta = step === "bar" ? beatsPerBar : 1;
  return clampBeat(currentBeat + direction * delta, maxBeat);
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

/** Multiplier for modifier-wheel zoom from wheel delta sign. */
export function wheelZoomFactor(delta: number): number {
  return delta > 0 ? 0.92 : 1.08;
}

/** Clamp a scroll offset to valid content bounds. */
export function clampScrollOffset(
  offset: number,
  contentSize: number,
  viewportSize: number,
): number {
  const maxOffset = Math.max(0, contentSize - viewportSize);
  return Math.min(maxOffset, Math.max(0, offset));
}

/**
 * Normalize Shift+wheel to horizontal scroll when the browser reports
 * vertical delta only. Returns true when the event was handled.
 */
export function applyShiftWheelHorizontalScroll(
  element: HTMLElement,
  event: Pick<WheelEvent, "shiftKey" | "deltaX" | "deltaY" | "preventDefault">,
): boolean {
  if (!event.shiftKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) {
    return false;
  }
  event.preventDefault();
  element.scrollLeft += event.deltaY;
  return true;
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

/** Repeating beat grid for piano roll (one vertical line per beat). */
export function beatGridBackground(pixelsPerBeat: number): string {
  const lineStart = Math.max(0, pixelsPerBeat - 1);
  const color = "var(--border-subtle)";
  return `repeating-linear-gradient(90deg, transparent 0, transparent ${lineStart}px, ${color} ${lineStart}px, ${color} ${pixelsPerBeat}px)`;
}

export function barGridBackground(beatsPerBar: number, pixelsPerBeat: number): string {
  const gridLine = (period: number, color: string) => {
    const lineStart = Math.max(0, period - 1);
    return `repeating-linear-gradient(90deg, transparent 0, transparent ${lineStart}px, ${color} ${lineStart}px, ${color} ${period}px)`;
  };

  const barPeriod = beatsPerBar * pixelsPerBeat;
  const beatPeriod = pixelsPerBeat;
  const sixteenthPeriod = pixelsPerBeat / 4;
  const layers = [
    gridLine(barPeriod, "color-mix(in srgb, var(--gray-400) 48%, transparent)"),
  ];

  if (pixelsPerBeat >= 12) {
    layers.push(
      gridLine(beatPeriod, "color-mix(in srgb, var(--gray-400) 26%, transparent)"),
    );
  }
  if (pixelsPerBeat >= DEFAULT_PIXELS_PER_BEAT) {
    layers.push(
      gridLine(
        sixteenthPeriod,
        "color-mix(in srgb, var(--gray-400) 13%, transparent)",
      ),
    );
  }

  return layers.join(", ");
}
