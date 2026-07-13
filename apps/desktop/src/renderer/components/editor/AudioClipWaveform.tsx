"use client";

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { waveformCache, type WaveformCacheStatus } from "@/lib/audio/waveform-cache";
import { getPeaksForDisplay } from "@/lib/audio/waveform-peaks";
import {
  computeCanvasLayout,
  intersectWithViewport,
  mapVisibleRegionToSource,
} from "@/lib/audio/waveform-viewport";
import { DEFAULT_AUDIO_GAIN } from "@/lib/editor/audio-clip-edit";

type AudioClipWaveformProps = {
  assetPath: string;
  /** Scopes cache keys so project-relative paths cannot collide across sessions. */
  cacheNamespace?: string;
  sourceOffsetBeats?: number;
  durationBeats: number;
  tempoBpm: number;
  gain?: number;
  fadeInBeats?: number;
  fadeOutBeats?: number;
  /**
   * `stretch` fills the full width with the audible source window (drawer).
   * `source` maps time proportionally so clip regions past the file stay empty.
   */
  fit?: "stretch" | "source";
  className?: string;
};

const PEAK_FILL_RATIO = 0.9;

function beatsToSeconds(beats: number, tempoBpm: number): number {
  if (tempoBpm <= 0) return 0;
  return (beats * 60) / tempoBpm;
}

function drawWaveform(
  ctx: CanvasRenderingContext2D,
  peaks: Float32Array,
  width: number,
  height: number,
  gain: number,
  fadeInBeats: number,
  fadeOutBeats: number,
  durationBeats: number,
  waveformLeft: number,
  waveformWidth: number,
  clipWidth: number,
  visibleLeft: number,
): void {
  const centerY = height / 2;
  const halfHeight = (height / 2) * PEAK_FILL_RATIO;
  const peakCount = peaks.length / 2;

  ctx.clearRect(0, 0, width, height);
  if (peakCount === 0 || waveformWidth <= 0) return;

  let peakAbs = 0;
  for (let peakIndex = 0; peakIndex < peakCount; peakIndex += 1) {
    const min = peaks[peakIndex * 2] ?? 0;
    const max = peaks[peakIndex * 2 + 1] ?? 0;
    peakAbs = Math.max(peakAbs, Math.abs(min), Math.abs(max));
  }
  const normalize = peakAbs > 1e-6 ? 1 / peakAbs : 1;
  const amplitudeScale = Math.max(0, gain) * halfHeight * normalize;

  ctx.fillStyle = "rgb(255 255 255 / 88%)";
  const barWidth = Math.max(1, waveformWidth / peakCount);
  const waveformRight = waveformLeft + waveformWidth;

  for (let peakIndex = 0; peakIndex < peakCount; peakIndex += 1) {
    const min = peaks[peakIndex * 2] ?? 0;
    const max = peaks[peakIndex * 2 + 1] ?? 0;
    const x = waveformLeft + (peakIndex / peakCount) * waveformWidth;
    const top = centerY - max * amplitudeScale;
    const bottom = centerY - min * amplitudeScale;
    const visibleBarWidth = Math.max(0, Math.min(barWidth, waveformRight - x));
    ctx.fillRect(x, top, visibleBarWidth, Math.max(1.5, bottom - top));
  }

  if (durationBeats <= 0 || clipWidth <= 0) return;

  const fadeInWidth = (fadeInBeats / durationBeats) * clipWidth;
  const fadeOutWidth = (fadeOutBeats / durationBeats) * clipWidth;
  const fadeInStart = -visibleLeft;
  const fadeOutStart = clipWidth - fadeOutWidth - visibleLeft;

  if (fadeInWidth > 0 && fadeInStart < width) {
    const gradient = ctx.createLinearGradient(fadeInStart, 0, fadeInStart + fadeInWidth, 0);
    gradient.addColorStop(0, "rgb(0 0 0 / 35%)");
    gradient.addColorStop(1, "rgb(0 0 0 / 0%)");
    ctx.fillStyle = gradient;
    ctx.fillRect(Math.max(0, fadeInStart), 0, fadeInWidth, height);
  }

  if (fadeOutWidth > 0 && fadeOutStart < width) {
    const gradient = ctx.createLinearGradient(fadeOutStart, 0, fadeOutStart + fadeOutWidth, 0);
    gradient.addColorStop(0, "rgb(0 0 0 / 0%)");
    gradient.addColorStop(1, "rgb(0 0 0 / 35%)");
    ctx.fillStyle = gradient;
    ctx.fillRect(Math.max(0, fadeOutStart), 0, fadeOutWidth, height);
  }
}

export const AudioClipWaveform = memo(function AudioClipWaveform({
  assetPath,
  cacheNamespace,
  sourceOffsetBeats = 0,
  durationBeats,
  tempoBpm,
  gain = DEFAULT_AUDIO_GAIN,
  fadeInBeats = 0,
  fadeOutBeats = 0,
  fit = "source",
  className,
}: AudioClipWaveformProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const isVisibleRef = useRef(false);
  const [status, setStatus] = useState<WaveformCacheStatus>({ state: "idle" });
  const [isVisible, setIsVisible] = useState(false);
  const [size, setSize] = useState({ width: 0, height: 0 });

  const namespace = cacheNamespace?.trim() || waveformCache.getNamespace();
  const cacheOptions = { namespace };

  isVisibleRef.current = isVisible;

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
  }, [assetPath, isVisible, namespace]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateSize = () => {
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

    const containerRect = container.getBoundingClientRect();
    const cssHeight = Math.max(size.height, containerRect.height);
    if (cssHeight <= 0) return;

    const viewport = {
      left: 0,
      top: 0,
      width: window.innerWidth,
      height: window.innerHeight,
    };
    const intersection = intersectWithViewport(
      {
        left: containerRect.left,
        top: containerRect.top,
        width: Math.max(size.width, containerRect.width),
        height: cssHeight,
      },
      viewport,
    );

    if (!intersection.isIntersecting || intersection.visibleWidth <= 0) {
      canvas.width = 0;
      canvas.height = 0;
      return;
    }

    const startSec = beatsToSeconds(sourceOffsetBeats, tempoBpm);
    const endSec = beatsToSeconds(sourceOffsetBeats + durationBeats, tempoBpm);
    const windowSeconds = Math.max(0, endSec - startSec);
    const sourceEndSec = Math.min(endSec, status.entry.durationSeconds);
    const audibleSeconds = Math.max(0, sourceEndSec - startSec);
    const fullCssWidth = Math.max(size.width, containerRect.width);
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

    canvas.width = layout.canvasWidth;
    canvas.height = layout.canvasHeight;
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
      gain,
      fadeInBeats,
      fadeOutBeats,
      durationBeats,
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
    gain,
    isVisible,
    size.height,
    size.width,
    sourceOffsetBeats,
    status,
    tempoBpm,
  ]);

  useEffect(() => {
    redraw();
  }, [redraw]);

  useEffect(() => {
    const onViewportChange = () => redraw();
    window.addEventListener("scroll", onViewportChange, true);
    window.addEventListener("resize", onViewportChange);
    return () => {
      window.removeEventListener("scroll", onViewportChange, true);
      window.removeEventListener("resize", onViewportChange);
    };
  }, [redraw]);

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
    <div
      ref={containerRef}
      className={classNames}
      style={{ position: "relative", overflow: "hidden" }}
      aria-hidden
    >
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
