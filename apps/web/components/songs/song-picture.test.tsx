import { readFileSync } from "node:fs";

import { SONG_COVERS } from "@composer/cloud/songs-contract";
import { describe, expect, it } from "vitest";

import { COVER_COLORS } from "./song-picture";
import { titleSize } from "./title-size";

const css = readFileSync(new URL("../../../../packages/ui/src/theme.css", import.meta.url), "utf8");

/** The hex color for `oklch(l c h)`, using the matrices in CSS Color 4. */
function hexOf(lightness: number, chroma: number, hue: number): string {
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const channels = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((value) => Math.round(255 * (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055)));
  return `#${channels.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

describe("the picture for a song's link", () => {
  it.each(SONG_COVERS)("has the color that the song page has behind %s", (cover) => {
    const [, ...numbers] = css.match(new RegExp(`--color-cover-${cover}: oklch\\(([\\d.]+) ([\\d.]+) ([\\d.]+)\\)`))!;
    const [lightness, chroma, hue] = numbers.map(Number);
    expect(COVER_COLORS[cover]).toBe(hexOf(lightness, chroma, hue));
  });

  it("makes a title smaller when it is long or has a long word", () => {
    const short = titleSize("Easy Now", 466);
    expect(titleSize("Supercalifragilistic", 466)).toBeLessThan(short);
    expect(titleSize("The night we drove all the way to the coast", 466)).toBeLessThan(short);
    expect(titleSize("x".repeat(120), 466)).toBeGreaterThanOrEqual(44);
  });
});
