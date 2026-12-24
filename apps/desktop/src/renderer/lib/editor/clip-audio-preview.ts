import type { AudioClip, ClipId } from "@composer/song";
import {
  audioFadeInHandleLeftPx,
  audioFadeOutHandleRightPx,
} from "./audio-clip-control-layout";
import { MIN_CLIP_VISUAL_WIDTH_PX } from "./clip-geometric-preview";
import { clipPreviewWidthStyle } from "./clip-geometric-preview";
import { beatToPx, HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR } from "./zoom";

export type AudioClipDragMode = "trim-start" | "trim-end" | "fade-in" | "fade-out";

export const AUDIO_CLIP_PREVIEW_ACTIVE_ATTR = "data-audio-clip-preview-active";
export const AUDIO_CLIP_PREVIEW_LOOPING_ATTR = "data-audio-clip-preview-looping";
export const AUDIO_CLIP_PREVIEW_SOURCE_OFFSET_VAR =
  "--editor-audio-clip-preview-source-offset-beats";
export const AUDIO_CLIP_PREVIEW_DURATION_VAR =
  "--editor-audio-clip-preview-duration-beats";
export const AUDIO_CLIP_PREVIEW_LOOP_LENGTH_VAR =
  "--editor-audio-clip-preview-loop-length-beats";
export const AUDIO_CLIP_PREVIEW_FADE_IN_VAR =
  "--editor-audio-clip-preview-fade-in-beats";
export const AUDIO_CLIP_PREVIEW_FADE_OUT_VAR =
  "--editor-audio-clip-preview-fade-out-beats";

type AudioClipPreviewListener = () => void;

const listenersByClipId = new Map<ClipId, Set<AudioClipPreviewListener>>();
const deferredClearGenerationByElement = new WeakMap<HTMLElement, number>();
let nextDeferredClearGeneration = 0;

function previewScaledLeftStyle(startBeat: number, pixelsPerBeat: number): string {
  const leftPx = beatToPx(startBeat, pixelsPerBeat);
  return `calc(${leftPx}px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1))`;
}

function previewScaledFadeHandleOffsetStyle(offsetPx: number): string {
  return `calc(${offsetPx}px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1))`;
}

function clipVisualWidthPx(durationBeats: number, pixelsPerBeat: number): number {
  return Math.max(beatToPx(durationBeats, pixelsPerBeat), MIN_CLIP_VISUAL_WIDTH_PX);
}

function readClipId(element: HTMLElement): ClipId | null {
  const clipId = element.dataset.clipId?.trim();
  return clipId ? clipId : null;
}

function cancelDeferredClears(element: HTMLElement): void {
  deferredClearGenerationByElement.set(element, ++nextDeferredClearGeneration);
}

function paintFadeHandles(
  element: HTMLElement,
  clip: AudioClip,
  pixelsPerBeat: number,
): void {
  const clipWidthPx = clipVisualWidthPx(clip.durationBeats, pixelsPerBeat);
  const fadeInHandle = element.querySelector<HTMLElement>(
    '[data-clip-action="fade-in"]',
  );
  const fadeOutHandle = element.querySelector<HTMLElement>(
    '[data-clip-action="fade-out"]',
  );

  if (fadeInHandle) {
    const fadeInLeftPx = audioFadeInHandleLeftPx(
      clip.fadeInBeats ?? 0,
      clip.durationBeats,
      clipWidthPx,
    );
    fadeInHandle.style.setProperty(
      "--fade-in-left",
      previewScaledFadeHandleOffsetStyle(fadeInLeftPx),
    );
  }

  if (fadeOutHandle) {
    const fadeOutRightPx = audioFadeOutHandleRightPx(
      clip.fadeOutBeats ?? 0,
      clip.durationBeats,
      clipWidthPx,
    );
    fadeOutHandle.style.setProperty(
      "--fade-out-right",
      previewScaledFadeHandleOffsetStyle(fadeOutRightPx),
    );
  }
}

function setPreviewWaveformVars(element: HTMLElement, clip: AudioClip): void {
  element.style.setProperty(
    AUDIO_CLIP_PREVIEW_SOURCE_OFFSET_VAR,
    String(clip.sourceOffsetBeats ?? 0),
  );
  element.style.setProperty(
    AUDIO_CLIP_PREVIEW_DURATION_VAR,
    String(clip.durationBeats),
  );
  if (clip.loopLengthBeats != null) {
    element.style.setProperty(
      AUDIO_CLIP_PREVIEW_LOOP_LENGTH_VAR,
      String(clip.loopLengthBeats),
    );
  } else {
    element.style.removeProperty(AUDIO_CLIP_PREVIEW_LOOP_LENGTH_VAR);
  }
  element.style.setProperty(
    AUDIO_CLIP_PREVIEW_FADE_IN_VAR,
    String(clip.fadeInBeats ?? 0),
  );
  element.style.setProperty(
    AUDIO_CLIP_PREVIEW_FADE_OUT_VAR,
    String(clip.fadeOutBeats ?? 0),
  );
  const isLooping =
    clip.loopLengthBeats != null && clip.loopLengthBeats < clip.durationBeats - 1e-6;
  element.setAttribute(AUDIO_CLIP_PREVIEW_LOOPING_ATTR, isLooping ? "true" : "false");
  element.setAttribute(AUDIO_CLIP_PREVIEW_ACTIVE_ATTR, "true");
}

function clearPreviewWaveformVars(element: HTMLElement): void {
  element.style.removeProperty(AUDIO_CLIP_PREVIEW_SOURCE_OFFSET_VAR);
  element.style.removeProperty(AUDIO_CLIP_PREVIEW_DURATION_VAR);
  element.style.removeProperty(AUDIO_CLIP_PREVIEW_LOOP_LENGTH_VAR);
  element.style.removeProperty(AUDIO_CLIP_PREVIEW_FADE_IN_VAR);
  element.style.removeProperty(AUDIO_CLIP_PREVIEW_FADE_OUT_VAR);
  element.removeAttribute(AUDIO_CLIP_PREVIEW_LOOPING_ATTR);
  element.removeAttribute(AUDIO_CLIP_PREVIEW_ACTIVE_ATTR);
}

export function notifyAudioClipPreview(clipId: ClipId): void {
  const listeners = listenersByClipId.get(clipId);
  if (!listeners) return;
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeAudioClipPreview(
  clipId: ClipId,
  listener: AudioClipPreviewListener,
): () => void {
  let listeners = listenersByClipId.get(clipId);
  if (!listeners) {
    listeners = new Set();
    listenersByClipId.set(clipId, listeners);
  }
  listeners.add(listener);
  return () => {
    const current = listenersByClipId.get(clipId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) {
      listenersByClipId.delete(clipId);
    }
  };
}

export function readAudioClipPreviewOverrides(
  clipElement: HTMLElement | null,
  fallback: {
    sourceOffsetBeats: number;
    durationBeats: number;
    loopLengthBeats?: number;
    fadeInBeats: number;
    fadeOutBeats: number;
  },
): {
  sourceOffsetBeats: number;
  durationBeats: number;
  loopLengthBeats?: number;
  fadeInBeats: number;
  fadeOutBeats: number;
} {
  if (!clipElement?.hasAttribute(AUDIO_CLIP_PREVIEW_ACTIVE_ATTR)) {
    return fallback;
  }

  const read = (varName: string, defaultValue: number): number => {
    const raw = clipElement.style.getPropertyValue(varName).trim();
    if (!raw) return defaultValue;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : defaultValue;
  };

  const readOptional = (varName: string): number | undefined => {
    const raw = clipElement.style.getPropertyValue(varName).trim();
    if (!raw) return undefined;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : undefined;
  };

  const loopLengthBeats = readOptional(AUDIO_CLIP_PREVIEW_LOOP_LENGTH_VAR);

  return {
    sourceOffsetBeats: read(
      AUDIO_CLIP_PREVIEW_SOURCE_OFFSET_VAR,
      fallback.sourceOffsetBeats,
    ),
    durationBeats: read(AUDIO_CLIP_PREVIEW_DURATION_VAR, fallback.durationBeats),
    ...(loopLengthBeats !== undefined ? { loopLengthBeats } : {}),
    fadeInBeats: read(AUDIO_CLIP_PREVIEW_FADE_IN_VAR, fallback.fadeInBeats),
    fadeOutBeats: read(AUDIO_CLIP_PREVIEW_FADE_OUT_VAR, fallback.fadeOutBeats),
  };
}

function restoreClipGeometry(
  element: HTMLElement,
  clip: AudioClip,
  pixelsPerBeat: number,
): void {
  element.style.setProperty(
    "--clip-left",
    previewScaledLeftStyle(clip.startBeat, pixelsPerBeat),
  );
  element.style.setProperty(
    "--clip-width",
    clipPreviewWidthStyle(clip.durationBeats, pixelsPerBeat),
  );
}

function finishAudioClipPreviewClear(
  element: HTMLElement,
  baseline: AudioClip | null,
  pixelsPerBeat: number,
): void {
  clearPreviewWaveformVars(element);
  if (baseline) {
    paintFadeHandles(element, baseline, pixelsPerBeat);
  }
  const clipId = readClipId(element);
  if (clipId) {
    notifyAudioClipPreview(clipId);
  }
}

export function paintAudioClipPreview(
  element: HTMLElement,
  previewClip: AudioClip,
  _baselineClip: AudioClip,
  pixelsPerBeat: number,
  _mode: AudioClipDragMode,
): void {
  cancelDeferredClears(element);
  restoreClipGeometry(element, previewClip, pixelsPerBeat);
  paintFadeHandles(element, previewClip, pixelsPerBeat);
  setPreviewWaveformVars(element, previewClip);
  element.classList.add("is-dragging");
  const clipId = readClipId(element);
  if (clipId) {
    notifyAudioClipPreview(clipId);
  }
}

export type ClearAudioClipPreviewOptions = {
  /** Defer waveform var clear until after React commits patched clip props. */
  deferWaveformClear?: boolean;
};

export function clearAudioClipPreview(
  element: HTMLElement,
  baseline: AudioClip | null,
  pixelsPerBeat: number,
  _mode: AudioClipDragMode,
  options?: ClearAudioClipPreviewOptions,
): void {
  cancelDeferredClears(element);
  const deferredGeneration = deferredClearGenerationByElement.get(element) ?? 0;
  element.classList.remove("is-dragging");

  if (!baseline) {
    element.style.removeProperty("--clip-left");
    element.style.removeProperty("--clip-width");
  } else {
    restoreClipGeometry(element, baseline, pixelsPerBeat);
  }

  if (options?.deferWaveformClear) {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (deferredClearGenerationByElement.get(element) !== deferredGeneration) return;
        finishAudioClipPreviewClear(element, baseline, pixelsPerBeat);
      });
    });
    return;
  }

  finishAudioClipPreviewClear(element, baseline, pixelsPerBeat);
}
