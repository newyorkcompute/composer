"use client";

import type { ReactNode } from "react";

const CURVE_STEPS = 160;

/** A line across the plot, from a height in percent for each place in percent. */
export function curvePath(heightAt: (x: number) => number, steps = CURVE_STEPS): string {
  const points = Array.from({ length: steps + 1 }, (_, step) => {
    const x = (step / steps) * 100;
    // The line is 2 pixels wide, so it needs a little room at the edges.
    const y = Math.min(99, Math.max(1, heightAt(x)));
    return `${x.toFixed(2)} ${y.toFixed(2)}`;
  });
  return `M${points.join("L")}`;
}

export const gridPath = (columns: readonly number[], rows: readonly number[] = []) =>
  [...columns.map((x) => `M${x} 0V100`), ...rows.map((y) => `M0 ${y}H100`)].join("");

export type PlotLabel = { text: string; x: number; y: number; side?: "left" | "right" };

/** A graph with a curve, a grid and room for a `PlotPoint` or more. All positions are in percent of the plot, from its top left. */
export function Plot({
  grid,
  baseline,
  curve,
  areaTo,
  labels,
  behind,
  children,
}: {
  grid: string;
  /** A stronger line, for what the sound is compared with. */
  baseline?: string;
  curve: string;
  /** Fills between the curve and this height. */
  areaTo?: number;
  labels: readonly PlotLabel[];
  /** Drawn under the curve. */
  behind?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="editor-plot">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        <path className="editor-plot-grid" d={grid} />
        {baseline ? <path className="editor-plot-baseline" d={baseline} /> : null}
        {behind}
        {areaTo === undefined ? null : (
          <path className="editor-plot-area" d={`${curve}L100 ${areaTo}L0 ${areaTo}Z`} />
        )}
        <path className="editor-plot-curve" d={curve} />
      </svg>
      {labels.map(({ text, x, y, side = "right" }) => (
        <span
          key={text}
          className="editor-plot-label"
          data-side={side}
          style={{ "--plot-x": `${x}%`, "--plot-y": `${y}%` }}
          aria-hidden
        >
          {text}
        </span>
      ))}
      {children}
    </div>
  );
}
