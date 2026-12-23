import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TRACK_ACCENT_SLOT_COUNT } from "@/lib/editor/track-accent-color";
import { PALETTE } from "./palette";

/** Hex for an OKLCH color, using the matrices in CSS Color 4. */
function oklchToHex(lightness: number, chroma: number, hue: number): string {
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  const channels = linear.map((value) => {
    const encoded = value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
    return Math.round(encoded * 255).toString(16).padStart(2, "0");
  });
  return `#${channels.join("")}`;
}

const css = readFileSync(new URL("../../globals.css", import.meta.url), "utf8");
const trackColors = Array.from(
  css.matchAll(/--track-\d: oklch\(([\d.]+) ([\d.]+) ([\d.]+)\);/g),
  (match) => ({ lightness: Number(match[1]), chroma: Number(match[2]), hue: Number(match[3]) }),
);

describe("PALETTE", () => {
  it("offers the track colors that globals.css defines, then gray", () => {
    expect(trackColors).toHaveLength(TRACK_ACCENT_SLOT_COUNT);
    expect(Object.values(PALETTE)).toEqual([
      ...trackColors.map(({ lightness, chroma, hue }) => oklchToHex(lightness, chroma, hue)),
      PALETTE.gray,
    ]);
  });

  it("keeps every track color vivid, and light enough for dark text", () => {
    for (const { lightness, chroma } of trackColors) {
      expect(lightness).toBeGreaterThanOrEqual(0.7);
      expect(lightness).toBeLessThanOrEqual(0.85);
      expect(chroma).toBeGreaterThanOrEqual(0.12);
    }
  });

  it("keeps track hues at least 25 degrees apart", () => {
    const hues = trackColors.map(({ hue }) => hue).sort((a, b) => a - b);
    const gaps = hues.map((hue, index) => (hues[index + 1] ?? hues[0]! + 360) - hue);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(25);
  });
});
