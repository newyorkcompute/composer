"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { waveformCache, type WaveformCacheStatus } from "@/lib/audio/waveform-cache";
import {
  computePeakNormalization,
  drawLoopedWaveform,
  drawWaveform,
  type LoopedWaveformSegment,
} from "@/lib/audio/waveform-draw";
import { getPeaksForDisplay } from "@/lib/audio/waveform-peaks";
import { peaksAsPlayed } from "@/lib/audio/peaks-as-played";
import { subscribeWaveformViewport } from "@/lib/audio/waveform-viewport-scheduler";
import { readAudioClipPreviewOverrides, subscribeAudioClipPreview } from "@/lib/editor/clip-audio-preview";
import {
  computeCanvasLayout,
  intersectWithViewport,
  mapVisibleRegionToSource,
} from "@/lib/audio/waveform-viewport";
import { subscribeColorScheme } from "@/lib/ui/color-scheme";
import { mapClipBeatsToSourceSeconds } from "@composer/desktop/shared/audio-clip-playback-timing";
import type { AudioClipAlignment } from "@composer/song/audio-clip-alignment";
import type { ClipTiming } from "@composer/song/clip-timing-schema";

/** Enough detail to find how loud a clip gets, whatever part of it is on screen. */
const LOUDNESS_DETAIL = 256;

/** The part of a clip that is on screen, which is all that the canvas covers. */
function measureVisiblePart(container: HTMLElement) {
  const { left, top, width, height } = container.getBoundingClientRect();
  return {
    width,
    height,
    ...intersectWithViewport(
      { left, top, width, height },
      { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight },
    ),
  };
}

type VisiblePart = ReturnType<typeof measureVisiblePart>;

function coversSamePart(drawn: VisiblePart | null, next: VisiblePart): boolean {
  if (!drawn || drawn.isIntersecting !== next.isIntersecting) return false;
  const isClose = (a: number, b: number) => Math.abs(a - b) < 0.01;
  return (
    isClose(drawn.width, next.width) &&
    isClose(drawn.height, next.height) &&
    isClose(drawn.visibleLeft, next.visibleLeft) &&
    isClose(drawn.visibleWidth, next.visibleWidth)
  );
}

/** A stretch of a file, in beats from its start. */
export type BeatSpan = { sourceOffsetBeats: number; durationBeats: number };

type AudioClipWaveformProps = {
  assetPath: string;
  /** When set, redraws only for arrangement preview updates on this clip. */
  clipId?: string;
  /** Scopes cache keys so project-relative paths cannot collide across sessions. */
  cacheNamespace?: string;
  sourceOffsetBeats?: number;
  /** Draws the audio backwards from this position in the file. */
  reversedFromBeats?: number;
  /** Draws hits where they play instead of where they were recorded. */
  timing?: ClipTiming;
  durationBeats: number;
  loopLengthBeats?: number;
  tempoBpm: number;
  /** The clip's volume, which makes the peaks taller or shorter. */
  gain?: number;
  fadeInBeats?: number;
  fadeOutBeats?: number;
  alignment?: AudioClipAlignment;
  /**
   * The stretch whose loudest peak fills the height, if it isn't the clip itself. Parts of one
   * take then keep their loudness next to each other.
   */
  loudnessSpan?: BeatSpan;
  /**
   * `stretch` fills the full width with the audible source window (drawer).
   * `source` maps time proportionally so clip regions past the file stay empty.
   */
  fit?: "stretch" | "source";
  /** The track or clip color. The CSS ink follows it, so a change repaints the peaks. */
  accentColor?: string;
  className?: string;
};

function beatsToSeconds(
  beats: number,
  tempoBpm: number,
  alignment?: AudioClipAlignment,
): number {
  return mapClipBeatsToSourceSeconds(beats, tempoBpm, alignment);
}

export const AudioClipWaveform = memo(function AudioClipWaveform({
  assetPath,
  clipId,
  cacheNamespace,
  sourceOffsetBeats = 0,
  reversedFromBeats,
  timing,
  durationBeats,
  loopLengthBeats,
  tempoBpm,
  gain = 1,
  fadeInBeats = 0,
  fadeOutBeats = 0,
  alignment,
  loudnessSpan,
  fit = "source",
  accentColor,
  className,
}: AudioClipWaveformProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<WaveformCacheStatus>({ state: "idle" });
  const [isVisible, setIsVisible] = useState(false);
  const drawnPartRef = useRef<VisiblePart | null>(null);

  const namespace = cacheNamespace?.trim() || waveformCache.getNamespace();
  const cacheOptions = useMemo(() => ({ namespace }), [namespace]);

  useEffect(() => {
    if (!isVisible) {
      setStatus({ state: "idle" });
      return;
    }

    const current = waveformCache.getStatus(assetPath, cacheOptions);
    if (current.state === "error" && current.canRetry) {
      setStatus(waveformCache.retry(assetPath, cacheOptions));
    } else if (current.state === "ready") {
      setStatus(current);
    } else {
      setStatus(waveformCache.request(assetPath, cacheOptions));
    }

    // The cache is only cleared when another song opens. This clip is about to go then, and its
    // file is no longer in the open project, so don't ask for it again.
    return waveformCache.subscribe(assetPath, setStatus, cacheOptions);
  }, [assetPath, cacheOptions, isVisible]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsVisible(entry?.isIntersecting ?? false);
      },
      { root: null, threshold: 0 },
    );
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const peaks = useMemo(
    () =>
      status.state === "ready"
        ? peaksAsPlayed(status.entry.peaks, { alignment, reversedFromBeats, timing }, tempoBpm)
        : null,
    [alignment, reversedFromBeats, status, tempoBpm, timing],
  );

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container || !isVisible || !peaks) return;

    const clipElement = clipId ? container.closest<HTMLElement>("[data-clip-id]") : null;
    const previewOverrides = readAudioClipPreviewOverrides(clipElement, {
      sourceOffsetBeats,
      durationBeats,
      loopLengthBeats,
      fadeInBeats,
      fadeOutBeats,
    });
    const drawSourceOffsetBeats = previewOverrides.sourceOffsetBeats;
    const drawDurationBeats = previewOverrides.durationBeats;
    const drawLoopLengthBeats = previewOverrides.loopLengthBeats;
    const drawFadeInBeats = previewOverrides.fadeInBeats;
    const drawFadeOutBeats = previewOverrides.fadeOutBeats;

    const intersection = measureVisiblePart(container);
    drawnPartRef.current = intersection;
    const { width: fullCssWidth, height: cssHeight } = intersection;
    if (cssHeight <= 0) return;

    if (!intersection.isIntersecting || intersection.visibleWidth <= 0) {
      canvas.width = 0;
      canvas.height = 0;
      return;
    }

    const layout = computeCanvasLayout(
      intersection.visibleLeft,
      intersection.visibleWidth,
      cssHeight,
      window.devicePixelRatio || 1,
    );

    if (layout.canvasWidth <= 0 || layout.canvasHeight <= 0) return;

    if (canvas.width !== layout.canvasWidth) {
      canvas.width = layout.canvasWidth;
    }
    if (canvas.height !== layout.canvasHeight) {
      canvas.height = layout.canvasHeight;
    }
    canvas.style.position = "absolute";
    canvas.style.left = `${layout.cssLeft}px`;
    canvas.style.width = `${layout.cssWidth}px`;
    canvas.style.height = "100%";
    canvas.style.top = "0";

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const scaleX = layout.cssWidth > 0 ? layout.canvasWidth / layout.cssWidth : layout.dpr;
    const scaleY = layout.cssHeight > 0 ? layout.canvasHeight / layout.cssHeight : layout.dpr;
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    ctx.fillStyle = getComputedStyle(canvas).color;

    /** Makes the loudest peak between two places of the file as tall as the waveform. */
    const normalization = (startSec: number, endSec: number) => {
      const [from, to] = loudnessSpan
        ? [
            beatsToSeconds(loudnessSpan.sourceOffsetBeats, tempoBpm, alignment),
            beatsToSeconds(
              loudnessSpan.sourceOffsetBeats + loudnessSpan.durationBeats,
              tempoBpm,
              alignment,
            ),
          ]
        : [startSec, endSec];
      return computePeakNormalization(getPeaksForDisplay(peaks, LOUDNESS_DETAIL, from, to));
    };

    const isLooping =
      drawLoopLengthBeats != null &&
      drawLoopLengthBeats > 0 &&
      drawLoopLengthBeats < drawDurationBeats - 1e-6;

    if (isLooping && drawDurationBeats > 0 && fullCssWidth > 0) {
      const cycleCssWidth = fullCssWidth * (drawLoopLengthBeats / drawDurationBeats);
      const cycleStartSec = beatsToSeconds(drawSourceOffsetBeats, tempoBpm, alignment);
      const cycleEndSec = beatsToSeconds(
        drawSourceOffsetBeats + drawLoopLengthBeats,
        tempoBpm,
        alignment,
      );
      const cycleWindowSec = Math.max(0, cycleEndSec - cycleStartSec);
      const cycleSourceEndSec = Math.min(cycleEndSec, peaks.durationSeconds);
      const cycleAudibleSec = Math.max(0, cycleSourceEndSec - cycleStartSec);
      const cycleAudibleCssWidth =
        cycleAudibleSec <= 0
          ? 0
          : fit === "stretch" || cycleWindowSec <= 0
          ? cycleCssWidth
          : cycleCssWidth * Math.min(1, cycleAudibleSec / cycleWindowSec);

      const segments: LoopedWaveformSegment[] = [];
      if (cycleCssWidth > 0 && cycleAudibleCssWidth > 0) {
        const visibleRight = intersection.visibleLeft + intersection.visibleWidth;
        const maxIteration = Math.ceil(drawDurationBeats / drawLoopLengthBeats) - 1;
        const startIteration = Math.max(0, Math.floor(intersection.visibleLeft / cycleCssWidth));
        const endIteration = Math.min(maxIteration, Math.floor(visibleRight / cycleCssWidth));

        for (let iteration = startIteration; iteration <= endIteration; iteration += 1) {
          const iterStartCss = iteration * cycleCssWidth;
          const iterEndCss = Math.min(fullCssWidth, (iteration + 1) * cycleCssWidth);
          const iterAudibleEndCss = Math.min(iterEndCss, iterStartCss + cycleAudibleCssWidth);
          const visStart = Math.max(iterStartCss, intersection.visibleLeft);
          const visEnd = Math.min(iterAudibleEndCss, visibleRight);
          const visWidth = visEnd - visStart;
          if (visWidth <= 0) continue;

          const startFraction = (visStart - iterStartCss) / cycleAudibleCssWidth;
          const endFraction = (visEnd - iterStartCss) / cycleAudibleCssWidth;
          const srcStart = cycleStartSec + cycleAudibleSec * startFraction;
          const srcEnd = cycleStartSec + cycleAudibleSec * endFraction;
          const segmentPeaks = getPeaksForDisplay(
            peaks,
            Math.max(1, Math.floor(visWidth)),
            srcStart,
            srcEnd,
          );
          segments.push({
            peaks: segmentPeaks,
            waveformLeft: visStart - intersection.visibleLeft,
            waveformWidth: visWidth,
            isRepeat: iteration > 0,
          });
        }
      }

      drawLoopedWaveform(
        ctx,
        segments,
        layout.cssWidth,
        cssHeight,
        drawFadeInBeats,
        drawFadeOutBeats,
        drawDurationBeats,
        fullCssWidth,
        intersection.visibleLeft,
        gain * normalization(cycleStartSec, cycleSourceEndSec),
      );
      return;
    }

    const startSec = beatsToSeconds(drawSourceOffsetBeats, tempoBpm, alignment);
    const endSec = beatsToSeconds(
      drawSourceOffsetBeats + drawDurationBeats,
      tempoBpm,
      alignment,
    );
    const windowSeconds = Math.max(0, endSec - startSec);
    const sourceEndSec = Math.min(endSec, peaks.durationSeconds);
    const audibleSeconds = Math.max(0, sourceEndSec - startSec);
    const drawWidth =
      audibleSeconds <= 0
        ? 0
        : fit === "stretch" || windowSeconds <= 0
        ? fullCssWidth
        : fullCssWidth * Math.min(1, audibleSeconds / windowSeconds);

    const visibleSource = mapVisibleRegionToSource(
      intersection.visibleLeft,
      intersection.visibleWidth,
      drawWidth,
      startSec,
      sourceEndSec,
    );

    const visiblePeaks = getPeaksForDisplay(
      peaks,
      visibleSource.pixelsWide,
      visibleSource.sourceStartSeconds,
      visibleSource.sourceEndSeconds,
    );

    drawWaveform(
      ctx,
      visiblePeaks,
      layout.cssWidth,
      cssHeight,
      drawFadeInBeats,
      drawFadeOutBeats,
      drawDurationBeats,
      visibleSource.audibleLeft,
      visibleSource.audibleWidth,
      fullCssWidth,
      intersection.visibleLeft,
      gain * normalization(startSec, sourceEndSec),
    );
  }, [
    clipId,
    durationBeats,
    fadeInBeats,
    fadeOutBeats,
    fit,
    gain,
    isVisible,
    loopLengthBeats,
    loudnessSpan,
    peaks,
    sourceOffsetBeats,
    tempoBpm,
    alignment,
  ]);

  useEffect(() => {
    redraw();
  }, [accentColor, redraw]);

  // Zooming resizes the clip in every frame and scrolling moves it. Observing the size
  // draws the new width before that frame is shown, so the peaks never lag behind the clip.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const redrawIfMoved = () => {
      if (!coversSamePart(drawnPartRef.current, measureVisiblePart(container))) redraw();
    };
    const observer = new ResizeObserver(redrawIfMoved);
    observer.observe(container);
    const unsubscribe = subscribeWaveformViewport(redrawIfMoved);
    return () => {
      observer.disconnect();
      unsubscribe();
    };
  }, [redraw]);

  useEffect(() => subscribeColorScheme(redraw), [redraw]);

  useEffect(() => {
    if (!clipId) return;
    return subscribeAudioClipPreview(clipId, redraw);
  }, [clipId, redraw]);

  const isLoading = isVisible && (status.state === "idle" || status.state === "loading");
  const isError = status.state === "error";
  const classNames = [
    "editor-waveform",
    className,
    isLoading ? "is-loading" : "",
    isError ? "is-error" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div ref={containerRef} className={classNames} aria-hidden>
      {isError ? (
        <svg
          className="editor-waveform-error"
          viewBox="0 0 100 20"
          preserveAspectRatio="none"
          aria-hidden
        >
          <line
            x1="0"
            y1="10"
            x2="100"
            y2="10"
            className="text-foreground/30"
            stroke="currentColor"
            strokeWidth="1"
            strokeDasharray="4 4"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      ) : (
        <canvas ref={canvasRef} />
      )}
    </div>
  );
});
