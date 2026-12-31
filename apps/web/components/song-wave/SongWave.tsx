"use client";

import { useEffect, useRef } from "react";
import { LONG_WAY_HOME } from "./long-way-home";

const COLORS = ["--track-0", "--track-1", "--track-2", "--track-3"];
const LINE_WIDTH = 2.5;
const LINE_STEP = 7;
/** Lines that pass in a second. */
const SPEED = 1.6;
/** How far apart the layers are in the song, so that they don't rise together. */
const LAYER_OFFSET = 113;
/** Slow enough that 30 frames a second look the same as 60. */
const FRAME_MS = 1000 / 30;
/** Where the layers spread over the whole panel. */
const START_SECONDS = 20;

/** Thin lines in the track colors, as tall as "Long Way Home" is loud. Only decoration. */
export function SongWave({ isMoving }: { isMoving: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const seconds = useRef(START_SECONDS);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;

    const styles = getComputedStyle(element);
    const lines = COLORS.map((name) => fadedLine(styles.getPropertyValue(name)));
    const lightMode = window.matchMedia("(prefers-color-scheme: light)");
    const draw = () => drawWave(context, lines, seconds.current, lightMode.matches);

    const resize = new ResizeObserver(() => {
      const density = Math.min(2, window.devicePixelRatio);
      element.width = Math.round(element.clientWidth * density);
      element.height = Math.round(element.clientHeight * density);
      context.setTransform(density, 0, 0, density, 0, 0);
      draw();
    });
    resize.observe(element);
    lightMode.addEventListener("change", draw);

    let frame = 0;
    let last = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (now - last < FRAME_MS - 1) return;
      seconds.current += Math.min(100, now - last) / 1000;
      last = now;
      draw();
    };
    const visibility = new IntersectionObserver((entries) => {
      cancelAnimationFrame(frame);
      if (!entries.at(-1)?.isIntersecting) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    });
    if (isMoving) visibility.observe(element);

    return () => {
      resize.disconnect();
      visibility.disconnect();
      lightMode.removeEventListener("change", draw);
      cancelAnimationFrame(frame);
    };
  }, [isMoving]);

  return <canvas ref={canvas} aria-hidden className="absolute inset-0 size-full" />;
}

function drawWave(
  context: CanvasRenderingContext2D,
  lines: HTMLCanvasElement[],
  seconds: number,
  isLight: boolean,
) {
  const { clientWidth: width, clientHeight: height } = context.canvas;
  context.clearRect(0, 0, width, height);
  context.globalCompositeOperation = isLight ? "multiply" : "lighter";
  lines.forEach((line, layer) => {
    for (let x = LINE_STEP / 2; x < width; x += LINE_STEP) {
      const loudness = loudnessAt(x / LINE_STEP + layer * LAYER_OFFSET + seconds * SPEED);
      const swell = Math.sin((x / width) * 4.1 + layer * 1.55 + seconds * 0.05);
      const middle = height * (0.5 + 0.34 * swell);
      const reach = height * (0.09 + 0.2 * loudness);
      context.drawImage(line, x, middle - reach, LINE_WIDTH, reach * 2);
    }
  });
}

/** Between two points of the outline it is a mix of both, and after its end it starts over. */
function loudnessAt(position: number) {
  const index = Math.floor(position);
  const part = position - index;
  const from = LONG_WAY_HOME[index % LONG_WAY_HOME.length]!;
  const to = LONG_WAY_HOME[(index + 1) % LONG_WAY_HOME.length]!;
  return from + (to - from) * part;
}

/** One line that fades out at both ends. Stretching it is faster than a new gradient for each line. */
function fadedLine(color: string) {
  const line = document.createElement("canvas");
  line.width = 1;
  line.height = 128;
  const context = line.getContext("2d")!;
  context.fillStyle = color;
  for (let y = 0; y < line.height; y++) {
    context.globalAlpha = 0.62 * (1 - Math.abs((y * 2) / (line.height - 1) - 1));
    context.fillRect(0, y, 1, 1);
  }
  return line;
}
