import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TRACK_ACCENT_SLOT_COUNT } from "@composer/song/track-colors";
import { PALETTE } from "@composer/song/palette";

interface Oklch {
  lightness: number;
  chroma: number;
  hue: number;
}

/** Linear sRGB for an OKLCH color, using the matrices in CSS Color 4. */
function oklchToLinear({ lightness, chroma, hue }: Oklch): [number, number, number] {
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function oklchToHex(color: Oklch): string {
  const channels = oklchToLinear(color).map((value) => {
    const encoded = value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
    return Math.round(encoded * 255).toString(16).padStart(2, "0");
  });
  return `#${channels.join("")}`;
}

/** Outside sRGB, a screen swaps in the nearest color it has, with another hue. */
function fitsSrgb(color: Oklch): boolean {
  return oklchToLinear(color).every((value) => value >= -0.0005 && value <= 1.0005);
}

/** WCAG contrast ratio. */
function contrast(first: Oklch, second: Oklch): number {
  const [dark, light] = [first, second]
    .map((color) => {
      const [red, green, blue] = oklchToLinear(color);
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    })
    .sort((a, b) => a - b);
  return (light! + 0.05) / (dark! + 0.05);
}

const css = readFileSync(new URL("../../../../../../packages/ui/src/theme.css", import.meta.url), "utf8");
const colors = Array.from(
  css.matchAll(/(--[\w-]+): oklch\(([\d.]+) ([\d.]+) ([\d.]+)\);/g),
  ([, name, lightness, chroma, hue]) => ({
    name: name!,
    lightness: Number(lightness),
    chroma: Number(chroma),
    hue: Number(hue),
  }),
);
const trackColors = colors.filter(({ name }) => /^--track-\d$/.test(name));

describe("PALETTE", () => {
  it("offers the track colors that theme.css defines, then gray", () => {
    expect(trackColors).toHaveLength(TRACK_ACCENT_SLOT_COUNT);
    expect(Object.values(PALETTE)).toEqual([
      ...trackColors.map(oklchToHex),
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

describe("theme.css colors", () => {
  it("only uses colors that every screen can show", () => {
    expect(colors.length).toBeGreaterThan(50);
    expect(colors.filter((color) => !fitsSrgb(color)).map(({ name }) => name)).toEqual([]);
  });

  // The light values come last, so they are the ones these find.
  const lightLimit = (name: string) =>
    Number(Array.from(css.matchAll(new RegExp(`${name}: ([\\d.]+);`, "g"))).at(-1)![1]);
  const lightSurfaces = ["page", "lane", "surface", "raised", "hover", "selected"].map(
    (name) => colors.findLast((color) => color.name === `--color-bg-${name}`)!,
  );

  it.each([
    ["text", "--track-ink-max-lightness", 0.8, 4.5],
    ["lines", "--track-line-max-lightness", 0.6, 3],
  ])("keeps %s in a track color readable in light mode", (_, limitName, chromaExponent, ratio) => {
    const limit = lightLimit(limitName);
    for (const track of trackColors) {
      const chroma = track.chroma * (limit / track.lightness) ** chromaExponent;
      const color = { ...track, lightness: limit, chroma };
      expect(fitsSrgb(color)).toBe(true);
      for (const surface of lightSurfaces) {
        expect(contrast(color, surface)).toBeGreaterThanOrEqual(ratio);
      }
    }
  });
});
