import type { TrackInsertParamSpec } from "./track-inserts";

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
      if (value < 20) return `${Number(value.toFixed(2))} Hz`;
      return value < 1000 ? `${Math.round(value)} Hz` : `${(value / 1000).toFixed(1)} kHz`;
    case "s":
      return value < 0.1 ? `${Math.round(value * 1000)} ms` : `${Number(value.toFixed(2))} s`;
    case "beats":
      return NOTE_LENGTHS[value] ?? `${value} beats`;
    case "switch":
      return value ? "on" : "off";
    case "":
      return String(Number(value.toFixed(1)));
  }
}

/** Read a device setting that someone typed. A number alone is in the unit it is shown in. */
export function parseTrackInsertParamValue(
  { unit, min, max }: Pick<TrackInsertParamSpec, "unit" | "min" | "max">,
  text: string,
  shown: number,
): number | null {
  const typed = text.trim().toLowerCase();
  const note = Object.entries(NOTE_LENGTHS).find(([, name]) => name === typed);
  if (unit === "beats" && note) return Number(note[0]);
  if (unit === "switch" && (typed === "on" || typed === "off")) return typed === "on" ? 1 : 0;

  const match = /^([+-]?(?:\d+\.?\d*|\.\d+))\s*(k?hz|k|ms|s|db|%|:1|beats)?$/.exec(
    typed.replace(",", ".").replace("\u2212", "-"),
  );
  if (!match) return null;
  const [, digits, suffix] = match;
  const isMilliseconds = suffix === "ms" || (suffix === undefined && shown < 0.1);
  const scale =
    unit === "%" ? 0.01
    : unit === "s" && isMilliseconds ? 0.001
    : unit === "Hz" && suffix?.startsWith("k") ? 1000
    : 1;
  return Math.min(max, Math.max(min, Number(digits) * scale));
}
