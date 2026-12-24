import {
  barBeats,
  countedBeatLength,
  type TimeSignature,
} from "@composer/desktop/shared/time-signature";

export const DEFAULT_PIXELS_PER_BEAT = 24;
export const DEFAULT_TRACK_ROW_HEIGHT = 60;

export const MIN_PIXELS_PER_BEAT = 1;
export const MAX_PIXELS_PER_BEAT = 64;
export const MIN_TRACK_ROW_HEIGHT = 36;
export const MAX_TRACK_ROW_HEIGHT = 96;

export const HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR =
  "--editor-horizontal-zoom-preview-scale";
export const HORIZONTAL_ZOOM_PREVIEW_INVERSE_SCALE_VAR =
  "--editor-horizontal-zoom-preview-inverse-scale";

/** CSS length that scales committed layout px by the inherited zoom-preview factor. */
export function previewScaledCssPx(basePx: number): string {
  return `calc(${basePx}px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1))`;
}

/** Cmd/Ctrl+wheel, including macOS trackpad pinch (Chromium reports pinch as ctrl+wheel). */
export function isTimeZoomWheelEvent(
  event: Pick<WheelEvent, "ctrlKey" | "metaKey">,
): boolean {
  return event.ctrlKey || event.metaKey;
}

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

/** The bar and the beat in it, both counted from 1. */
export function barAndBeat(
  beat: number,
  timeSignature: TimeSignature,
): { bar: number; beat: number } {
  const barLength = barBeats(timeSignature);
  return {
    bar: Math.floor(beat / barLength) + 1,
    beat: Math.floor((beat % barLength) / countedBeatLength(timeSignature)) + 1,
  };
}

export function formatSeekAriaValue(projectBeat: number, timeSignature: TimeSignature): string {
  const { bar, beat } = barAndBeat(projectBeat, timeSignature);
  return `Bar ${bar}, beat ${beat}`;
}

export function stepSeekBeat(
  currentBeat: number,
  direction: -1 | 1,
  timeSignature: TimeSignature,
  maxBeat: number,
  step: "beat" | "bar" = "beat",
): number {
  const delta = step === "bar" ? barBeats(timeSignature) : countedBeatLength(timeSignature);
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

export function rulerLabelStep(
  pixelsPerBar: number,
  minLabelSpacingPx = 72,
): number {
  if (pixelsPerBar <= 0) return 1;
  const minimumStep = Math.max(1, Math.ceil(minLabelSpacingPx / pixelsPerBar));
  let step = 1;
  while (step < minimumStep) step *= 2;
  return step;
}

/** ~1% zoom change per wheel delta unit (macOS trackpad pinch). */
const WHEEL_ZOOM_RATE = 0.01;
/** Cap single-event delta so zoom stays within ~25% per wheel event. */
const WHEEL_ZOOM_MAX_DELTA = 22;

/**
 * Continuous zoom multiplier from modifier-wheel delta magnitude.
 * Neutral at zero; symmetric so opposite deltas are reciprocal.
 */
export function wheelZoomFactor(delta: number): number {
  if (delta === 0) return 1;
  const clamped = Math.max(
    -WHEEL_ZOOM_MAX_DELTA,
    Math.min(WHEEL_ZOOM_MAX_DELTA, delta),
  );
  return Math.exp(-WHEEL_ZOOM_RATE * clamped);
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

const MIN_GRID_STEP_PX = 6;

/** Piano roll grid: a line per beat, and fainter lines for finer snap steps with room to show. */
export function beatGridBackground(
  pixelsPerBeat: number,
  beatLength: number,
  snapBeats: number | null = null,
): string {
  const gridLine = (period: number, color: string) => {
    const lineStart = Math.max(0, period - 1);
    return `repeating-linear-gradient(90deg, transparent 0, transparent ${lineStart}px, ${color} ${lineStart}px, ${color} ${period}px)`;
  };
  const beatLines = gridLine(beatLength * pixelsPerBeat, "var(--border-subtle)");
  if (snapBeats === null || snapBeats >= beatLength) return beatLines;

  const stepPx = snapBeats * pixelsPerBeat;
  if (stepPx < MIN_GRID_STEP_PX) return beatLines;
  const stepLines = gridLine(
    stepPx,
    "color-mix(in oklab, var(--border-subtle) 50%, transparent)",
  );
  return `${beatLines}, ${stepLines}`;
}

export function barGridBackground(timeSignature: TimeSignature, pixelsPerBeat: number): string {
  const gridLine = (period: number, color: string) => {
    const scaledPeriod = `calc(${period}px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1))`;
    const lineStart = `calc(${period}px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1) - 1px)`;
    return `repeating-linear-gradient(90deg, transparent 0, transparent ${lineStart}, ${color} ${lineStart}, ${color} ${scaledPeriod})`;
  };

  const barPeriod = barBeats(timeSignature) * pixelsPerBeat;
  const beatPeriod = countedBeatLength(timeSignature) * pixelsPerBeat;
  const sixteenthPeriod = pixelsPerBeat / 4;
  const layers = [
    gridLine(barPeriod, "color-mix(in oklab, var(--color-grid-line) 48%, transparent)"),
  ];

  if (beatPeriod >= 12) {
    layers.push(
      gridLine(beatPeriod, "color-mix(in oklab, var(--color-grid-line) 26%, transparent)"),
    );
  }
  if (pixelsPerBeat >= DEFAULT_PIXELS_PER_BEAT) {
    layers.push(
      gridLine(
        sixteenthPeriod,
        "color-mix(in oklab, var(--color-grid-line) 13%, transparent)",
      ),
    );
  }

  return layers.join(", ");
}
