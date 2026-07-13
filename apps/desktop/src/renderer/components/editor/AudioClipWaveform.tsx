"use client";

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { waveformCache, type WaveformCacheStatus } from "@/lib/audio/waveform-cache";
import { getPeaksForDisplay } from "@/lib/audio/waveform-peaks";
import { DEFAULT_AUDIO_GAIN } from "@/lib/editor/audio-clip-edit";

type AudioClipWaveformProps = {
  assetPath: string;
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
  drawWidth: number,
): void {
  const centerY = height / 2;
  const halfHeight = (height / 2) * PEAK_FILL_RATIO;
  const peakCount = peaks.length / 2;

  ctx.clearRect(0, 0, width, height);
  if (peakCount === 0 || drawWidth <= 0) return;

  let peakAbs = 0;
  for (let peakIndex = 0; peakIndex < peakCount; peakIndex += 1) {
    const min = peaks[peakIndex * 2] ?? 0;
    const max = peaks[peakIndex * 2 + 1] ?? 0;
    peakAbs = Math.max(peakAbs, Math.abs(min), Math.abs(max));
  }
  const normalize = peakAbs > 1e-6 ? 1 / peakAbs : 1;
  const amplitudeScale = Math.max(0, gain) * halfHeight * normalize;

  ctx.fillStyle = "rgb(255 255 255 / 88%)";
  const barWidth = Math.max(1, drawWidth / peakCount);

  for (let peakIndex = 0; peakIndex < peakCount; peakIndex += 1) {
    const min = peaks[peakIndex * 2] ?? 0;
    const max = peaks[peakIndex * 2 + 1] ?? 0;
    const x = (peakIndex / peakCount) * drawWidth;
    const top = centerY - max * amplitudeScale;
    const bottom = centerY - min * amplitudeScale;
    ctx.fillRect(x, top, barWidth, Math.max(1.5, bottom - top));
  }

  if (durationBeats <= 0) return;

  const fadeInWidth = (fadeInBeats / durationBeats) * width;
  const fadeOutWidth = (fadeOutBeats / durationBeats) * width;

  if (fadeInWidth > 0) {
    const gradient = ctx.createLinearGradient(0, 0, fadeInWidth, 0);
    gradient.addColorStop(0, "rgb(0 0 0 / 35%)");
    gradient.addColorStop(1, "rgb(0 0 0 / 0%)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, fadeInWidth, height);
  }

  if (fadeOutWidth > 0) {
    const gradient = ctx.createLinearGradient(width - fadeOutWidth, 0, width, 0);
    gradient.addColorStop(0, "rgb(0 0 0 / 0%)");
    gradient.addColorStop(1, "rgb(0 0 0 / 35%)");
    ctx.fillStyle = gradient;
    ctx.fillRect(width - fadeOutWidth, 0, fadeOutWidth, height);
  }
}

export const AudioClipWaveform = memo(function AudioClipWaveform({
  assetPath,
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
  const [status, setStatus] = useState<WaveformCacheStatus>(() =>
    waveformCache.getStatus(assetPath),
  );
  const [isVisible, setIsVisible] = useState(true);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const current = waveformCache.getStatus(assetPath);
    if (current.state === "error" && current.canRetry) {
      setStatus(waveformCache.retry(assetPath));
    } else {
      setStatus(waveformCache.request(assetPath));
    }
    return waveformCache.subscribe((path, nextStatus) => {
      if (path === assetPath) {
        setStatus(nextStatus);
      }
    });
  }, [assetPath]);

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

    const rect = container.getBoundingClientRect();
    const cssWidth = Math.max(size.width, rect.width);
    const cssHeight = Math.max(size.height, rect.height);
    if (cssWidth <= 0 || cssHeight <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(cssWidth * dpr));
    canvas.height = Math.max(1, Math.floor(cssHeight * dpr));
    canvas.style.width = "100%";
    canvas.style.height = "100%";

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const startSec = beatsToSeconds(sourceOffsetBeats, tempoBpm);
    const endSec = beatsToSeconds(sourceOffsetBeats + durationBeats, tempoBpm);
    const windowSeconds = Math.max(0, endSec - startSec);
    const sourceEndSec = Math.min(endSec, status.entry.durationSeconds);
    const audibleSeconds = Math.max(0, sourceEndSec - startSec);
    const drawWidth =
      fit === "stretch" || windowSeconds <= 0
        ? cssWidth
        : cssWidth * Math.min(1, audibleSeconds / windowSeconds);

    const peaks = getPeaksForDisplay(
      status.entry.peaks,
      Math.max(1, Math.floor(drawWidth)),
      startSec,
      Math.max(startSec + 1e-6, sourceEndSec),
    );

    drawWaveform(
      ctx,
      peaks,
      cssWidth,
      cssHeight,
      gain,
      fadeInBeats,
      fadeOutBeats,
      durationBeats,
      drawWidth,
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

  const isLoading = status.state === "idle" || status.state === "loading";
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
