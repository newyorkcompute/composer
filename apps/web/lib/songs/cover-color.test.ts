/* eslint-disable no-restricted-syntax -- pictures in made-up colors, which are not part of the interface */
import sharp from "sharp";
import { expect, it } from "vitest";

import { coverColor } from "./cover-color";

/** A picture with these colors side by side, each as wide as its number says. */
async function picture(...stripes: [color: string, width: number][]) {
  const width = stripes.reduce((sum, [, wide]) => sum + wide, 0);
  let left = 0;
  const parts = stripes.map(([background, wide]) => {
    const part = { input: { create: { width: wide, height: 100, channels: 3 as const, background } }, left, top: 0 };
    left += wide;
    return part;
  });
  return sharp({ create: { width, height: 100, channels: 3, background: "white" } }).composite(parts).png().toBuffer();
}

const channels = (hex: string) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));

/** As WCAG counts it. */
function contrastWithWhite(hex: string) {
  const [r, g, b] = channels(hex).map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

it.each(["#ffffff", "#000000", "#ffff00", "#00ffff", "#00ff00", "#ff00ff", "#ff0000", "#0000ff"])(
  "leaves white text easy to read beside a picture that is all %s",
  async (color) => {
    expect(contrastWithWhite(await coverColor(await picture([color, 100])))).toBeGreaterThan(6);
  },
);

it("takes the color that the picture has most of, not a gray mix of two", async () => {
  const [red, , blue] = channels(await coverColor(await picture(["#e07020", 60], ["#2070e0", 40])));
  expect(red).toBeGreaterThan(blue + 50);
});

it("stays gray for a gray picture with a small spot of color", async () => {
  const shown = channels(await coverColor(await picture(["#808080", 99], ["#ff0000", 1])));
  expect(Math.max(...shown) - Math.min(...shown)).toBeLessThan(25);
});
