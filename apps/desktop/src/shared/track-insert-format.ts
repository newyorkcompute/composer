import type { TrackInsertParamSpec } from "@composer/desktop/shared/track-inserts";

const NOTE_LENGTHS: Partial<Record<number, string>> = {
  0.25: "1/16",
  0.5: "1/8",
  0.75: "1/8 dotted",
  1: "1/4",
  1.5: "1/4 dotted",
  2: "1/2",
};

/** Write a device setting the way people read it, with its unit. */
export function formatTrackInsertParamValue(
  { unit, min }: Pick<TrackInsertParamSpec, "unit" | "min">,
  value: number,
): string {
  switch (unit) {
    case "%":
      return `${Math.round(value * 100)}%`;
    case ":1":
      return `${Number(value.toFixed(1))}:1`;
    case "dB": {
      const rounded = Math.round(value * 10) / 10;
      // A plus sign tells a boost from a cut. A setting that only goes up needs none.
      return `${rounded > 0 && min < 0 ? "+" : ""}${rounded || 0} dB`;
    }
    case "Hz":
      return value < 1000 ? `${Math.round(value)} Hz` : `${(value / 1000).toFixed(1)} kHz`;
    case "s":
      return value < 0.1 ? `${Math.round(value * 1000)} ms` : `${Number(value.toFixed(2))} s`;
    case "beats":
      return NOTE_LENGTHS[value] ?? `${value} beats`;
    case "":
      return String(Number(value.toFixed(1)));
  }
}
