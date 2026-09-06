import type { TrackInsertParamSpec } from "@composer/desktop/shared/track-inserts";

/** Format a persisted insert parameter for display in the FX popover. */
export function formatTrackInsertParamValue(
  spec: Pick<TrackInsertParamSpec, "name" | "unit">,
  value: number,
): string {
  if (spec.name === "wet") {
    return `${Math.round(value * 100)}%`;
  }

  if (spec.name === "ratio") {
    const formatted = Number.isInteger(value)
      ? String(value)
      : value.toFixed(1).replace(/\.0$/, "");
    return `${formatted}:1`;
  }

  if (spec.unit === "dB") {
    const rounded = Math.round(value * 10) / 10;
    const sign = rounded > 0 ? "+" : "";
    const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
    return `${sign}${text} dB`;
  }

  if (spec.unit === "s") {
    if (value < 0.1) {
      return `${Math.round(value * 1000)} ms`;
    }
    const text = value.toFixed(value >= 1 ? 2 : 3).replace(/\.?0+$/, "");
    return `${text} s`;
  }

  return String(value);
}
