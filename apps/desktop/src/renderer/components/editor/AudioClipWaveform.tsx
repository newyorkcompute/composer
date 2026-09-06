"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState, useLayoutEffect } from "react";
import { waveformCache, type WaveformCacheStatus } from "@/lib/audio/waveform-cache";
import { drawWaveform } from "@/lib/audio/waveform-draw";
import { getPeaksForDisplay } from "@/lib/audio/waveform-peaks";
import { subscribeWaveformViewport } from "@/lib/audio/waveform-viewport-scheduler";
import { readAudioClipPreviewOverrides, subscribeAudioClipPreview } from "@/lib/editor/clip-audio-preview";
import {
  computeCanvasLayout,
  intersectWithViewport,
  mapVisibleRegionToSource,
} from "@/lib/audio/waveform-viewport";
import { HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR } from "@/lib/editor/zoom";
import { mapClipBeatsToSourceSeconds } from "@composer/desktop/shared/audio-clip-playback-timing";
import type { AudioClipAlignment } from "@composer/desktop/shared/audio-clip-alignment";

const WAVEFORM_CANVAS_LEFT_VAR = "--editor-waveform-canvas-left";

type AudioClipWaveformProps = {
  assetPath: string;
  /** When set, redraws only for arrangement preview updates on this clip. */
  clipId?: string;
  /** Scopes cache keys so project-relative paths cannot collide across sessions. */
  cacheNamespace?: string;
  sourceOffsetBeats?: number;
  durationBeats: number;
  tempoBpm: number;
  fadeInBeats?: number;
  fadeOutBeats?: number;
  alignment?: AudioClipAlignment;
  /**
   * `stretch` fills the full width with the audible source window (drawer).
   * `source` maps time proportionally so clip regions past the file stay empty.
   */
  fit?: "stretch" | "source";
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
  durationBeats,
  tempoBpm,
  fadeInBeats = 0,
  fadeOutBeats = 0,
  alignment,
  fit = "source",
  className,
}: AudioClipWaveformProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<WaveformCacheStatus>({ state: "idle" });
  const [isVisible, setIsVisible] = useState(false);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const isVisibleRef = useRef(isVisible);
  useLayoutEffect(() => {
    isVisibleRef.current = isVisible;
  });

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

    return waveformCache.subscribe((key, nextStatus) => {
      if (key.namespace !== namespace || key.assetPath !== assetPath) return;

      if (nextStatus.state === "idle") {
        if (isVisibleRef.current) {
          setStatus(waveformCache.request(assetPath, cacheOptions));
        } else {
          setStatus({ state: "idle" });
        }
        return;
      }

      setStatus(nextStatus);
    });
  }, [assetPath, cacheOptions, isVisible, namespace]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateSize = () => {
      if (container.closest('[data-zoom-preview="true"]')) return;
      const rect = container.getBoundingClientRect();
      const width = Math.max(0, rect.width);
      const height = Math.max(0, rect.height);
      setSize((prev) =>
        Math.abs(prev.width - width) < 0.5 && Math.abs(prev.height - height) < 0.5
          ? prev
          : { width, height },
      );
    };

    updateSize();
    const observer = new ResizeObserver(() => updateSize());
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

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

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container || !isVisible || status.state !== "ready") return;

    const clipElement = container.closest("[data-clip-id]") as HTMLElement | null;
    const previewOverrides = readAudioClipPreviewOverrides(clipElement, {
      sourceOffsetBeats,
      durationBeats,
      fadeInBeats,
      fadeOutBeats,
    });
    const drawSourceOffsetBeats = previewOverrides.sourceOffsetBeats;
    const drawDurationBeats = previewOverrides.durationBeats;
    const drawFadeInBeats = previewOverrides.fadeInBeats;
    const drawFadeOutBeats = previewOverrides.fadeOutBeats;

    const containerRect = container.getBoundingClientRect();
    const cssHeight = Math.max(size.height, containerRect.height);
    if (cssHeight <= 0) return;

    const viewport = {
      left: 0,
      top: 0,
      width: window.innerWidth,
      height: window.innerHeight,
    };
    const cssWidth = containerRect.width;
    const intersection = intersectWithViewport(
      {
        left: containerRect.left,
        top: containerRect.top,
        width: cssWidth,
        height: cssHeight,
      },
      viewport,
    );

    if (!intersection.isIntersecting || intersection.visibleWidth <= 0) {
      canvas.width = 0;
      canvas.height = 0;
      return;
    }

    const startSec = beatsToSeconds(drawSourceOffsetBeats, tempoBpm, alignment);
    const endSec = beatsToSeconds(
      drawSourceOffsetBeats + drawDurationBeats,
      tempoBpm,
      alignment,
    );
    const windowSeconds = Math.max(0, endSec - startSec);
    const sourceEndSec = Math.min(endSec, status.entry.durationSeconds);
    const audibleSeconds = Math.max(0, sourceEndSec - startSec);
    const fullCssWidth = cssWidth;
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
    canvas.style.setProperty(WAVEFORM_CANVAS_LEFT_VAR, `${layout.cssLeft}px`);
    canvas.style.left = `calc(var(${WAVEFORM_CANVAS_LEFT_VAR}) * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1))`;
    canvas.style.width = `${layout.cssWidth}px`;
    canvas.style.height = "100%";
    canvas.style.top = "0";

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const scaleX = layout.cssWidth > 0 ? layout.canvasWidth / layout.cssWidth : layout.dpr;
    const scaleY = layout.cssHeight > 0 ? layout.canvasHeight / layout.cssHeight : layout.dpr;
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

    const peaks = getPeaksForDisplay(
      status.entry.peaks,
      visibleSource.pixelsWide,
      visibleSource.sourceStartSeconds,
      visibleSource.sourceEndSeconds,
    );

    drawWaveform(
      ctx,
      peaks,
      layout.cssWidth,
      cssHeight,
      drawFadeInBeats,
      drawFadeOutBeats,
      drawDurationBeats,
      visibleSource.audibleLeft,
      visibleSource.audibleWidth,
      fullCssWidth,
      intersection.visibleLeft,
    );
  }, [
    durationBeats,
    fadeInBeats,
    fadeOutBeats,
    fit,
    isVisible,
    size.height,
    sourceOffsetBeats,
    status,
    tempoBpm,
    alignment,
  ]);

  useEffect(() => {
    redraw();
  }, [redraw]);

  useEffect(() => subscribeWaveformViewport(redraw), [redraw]);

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
            stroke="rgb(255 255 255 / 30%)"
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
