import { PIANO_ROW_HEIGHT } from "./piano-roll";
import {
  clampScrollOffset,
  computeHorizontalZoomScroll,
  computeVerticalZoomScroll,
  stepZoom,
  wheelZoomFactor,
  zoomPercent,
} from "./zoom";

export { clampScrollOffset, computeHorizontalZoomScroll, computeVerticalZoomScroll };

export const DEFAULT_PIANO_PIXELS_PER_BEAT = 24;
export const MIN_PIANO_PIXELS_PER_BEAT = 12;
export const MAX_PIANO_PIXELS_PER_BEAT = 96;

export const DEFAULT_PIANO_ROW_HEIGHT = PIANO_ROW_HEIGHT;
export const MIN_PIANO_ROW_HEIGHT = 8;
export const MAX_PIANO_ROW_HEIGHT = 26;

export function clampPianoPixelsPerBeat(value: number): number {
  return Math.min(MAX_PIANO_PIXELS_PER_BEAT, Math.max(MIN_PIANO_PIXELS_PER_BEAT, value));
}

export function clampPianoRowHeight(value: number): number {
  return Math.min(MAX_PIANO_ROW_HEIGHT, Math.max(MIN_PIANO_ROW_HEIGHT, value));
}

export function pianoHorizontalZoomPercent(pixelsPerBeat: number): number {
  return zoomPercent(pixelsPerBeat, DEFAULT_PIANO_PIXELS_PER_BEAT);
}

export function pianoVerticalZoomPercent(rowHeight: number): number {
  return zoomPercent(rowHeight, DEFAULT_PIANO_ROW_HEIGHT);
}

export function stepPianoHorizontalZoom(
  current: number,
  direction: "in" | "out",
): number {
  return stepZoom(
    current,
    direction,
    MIN_PIANO_PIXELS_PER_BEAT,
    MAX_PIANO_PIXELS_PER_BEAT,
  );
}

export function stepPianoVerticalZoom(
  current: number,
  direction: "in" | "out",
): number {
  return stepZoom(
    current,
    direction,
    MIN_PIANO_ROW_HEIGHT,
    MAX_PIANO_ROW_HEIGHT,
  );
}

export function pianoWheelZoomPixelsPerBeat(
  current: number,
  delta: number,
): number {
  return clampPianoPixelsPerBeat(current * wheelZoomFactor(delta));
}

export function pianoWheelZoomRowHeight(current: number, delta: number): number {
  return clampPianoRowHeight(current * wheelZoomFactor(delta));
}

/** Trailing space after the clip when fitting or sizing piano-roll content width. */
export const PIANO_ROLL_FIT_END_GUTTER = 32;

/**
 * Pixels-per-beat that fits a clip duration into the viewport with a modest end gutter,
 * clamped to the piano roll zoom range. Invalid dimensions fall back to the default zoom.
 */
export function computeFittedPianoPixelsPerBeat(
  clipDurationBeats: number,
  viewportWidth: number,
  endGutter = PIANO_ROLL_FIT_END_GUTTER,
): number {
  if (!Number.isFinite(clipDurationBeats) || clipDurationBeats <= 0) {
    return DEFAULT_PIANO_PIXELS_PER_BEAT;
  }
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) {
    return DEFAULT_PIANO_PIXELS_PER_BEAT;
  }
  const availableWidth = Math.max(0, viewportWidth - endGutter);
  return clampPianoPixelsPerBeat(availableWidth / clipDurationBeats);
}

/** Content width for the piano-roll grid: at least the viewport, otherwise clip width + gutter. */
export function pianoRollContentWidth(
  viewportWidth: number,
  clipPixelWidth: number,
  endGutter = PIANO_ROLL_FIT_END_GUTTER,
): number {
  const safeViewport = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 0;
  const safeClipWidth =
    Number.isFinite(clipPixelWidth) && clipPixelWidth > 0 ? clipPixelWidth : 0;
  return Math.max(safeViewport, safeClipWidth + endGutter);
}
