"use client";

import { useLayoutEffect, useRef, useState } from "react";

import { paintPreviewWaveform } from "@/lib/audio/sample-preview-waveform";
import { subscribeColorScheme } from "@/lib/ui/color-scheme";

export function SamplePreviewWaveform({
  peaks,
  progress,
}: {
  peaks: Float32Array | null;
  progress: number;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const measure = () => setWidth(wrap.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(wrap);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const paint = () =>
      paintPreviewWaveform(canvas, wrap.clientWidth, wrap.clientHeight, peaks, progress);
    paint();
    return subscribeColorScheme(paint);
  }, [peaks, progress, width]);

  return (
    <div ref={wrapRef} className="editor-browser-preview-wave">
      <canvas ref={canvasRef} data-testid="sample-preview-waveform" aria-hidden />
    </div>
  );
}
