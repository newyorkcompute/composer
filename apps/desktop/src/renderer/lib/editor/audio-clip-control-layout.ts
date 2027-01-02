import type { Beat } from "@composer/song";

export const AUDIO_FADE_HANDLE_SIZE_PX = 10;
/** The right margin of `.editor-clip-fade-out` in globals.css. */
export const AUDIO_FADE_OUT_HANDLE_MARGIN_PX = 6;
export const AUDIO_TRIM_HANDLE_WIDTH_PX = 6;
/** Minimum inset so zero-fade handles stay inside the clip and clear trim targets. */
export const AUDIO_FADE_HANDLE_EDGE_INSET_PX = AUDIO_TRIM_HANDLE_WIDTH_PX + 2;

function clampFadeHandleOffset(
  centerPx: number,
  clipWidthPx: number,
): number {
  const minOffset = AUDIO_FADE_HANDLE_EDGE_INSET_PX;
  const maxOffset = Math.max(
    minOffset,
    clipWidthPx - AUDIO_FADE_HANDLE_SIZE_PX,
  );
  const desired = centerPx - AUDIO_FADE_HANDLE_SIZE_PX / 2;
  return Math.min(maxOffset, Math.max(minOffset, desired));
}

/** Left offset (px) for the fade-in handle within the clip. */
export function audioFadeInHandleLeftPx(
  fadeInBeats: Beat,
  clipDurationBeats: Beat,
  clipWidthPx: number,
): number {
  if (clipWidthPx <= 0 || clipDurationBeats <= 0) {
    return AUDIO_FADE_HANDLE_EDGE_INSET_PX;
  }
  const centerX = (fadeInBeats / clipDurationBeats) * clipWidthPx;
  return clampFadeHandleOffset(centerX, clipWidthPx);
}

/** Right offset (px) for the fade-out handle within the clip. */
export function audioFadeOutHandleRightPx(
  fadeOutBeats: Beat,
  clipDurationBeats: Beat,
  clipWidthPx: number,
): number {
  if (clipWidthPx <= 0 || clipDurationBeats <= 0) {
    return AUDIO_FADE_HANDLE_EDGE_INSET_PX;
  }
  const centerFromRight = (fadeOutBeats / clipDurationBeats) * clipWidthPx;
  return clampFadeHandleOffset(centerFromRight, clipWidthPx);
}

/**
 * Where a handle is, as a part of the clip's width, so that it stays in place while zooming.
 * A short clip gets narrower than that while zooming out, so the handle also stays inside it.
 */
export function fadeHandleOffsetCss(offsetPx: number, clipWidthPx: number, marginPx = 0): string {
  if (clipWidthPx <= 0) {
    return `${offsetPx}px`;
  }
  const roomPx = AUDIO_FADE_HANDLE_SIZE_PX + marginPx;
  return `min(${(offsetPx / clipWidthPx) * 100}%, 100% - ${roomPx}px)`;
}
