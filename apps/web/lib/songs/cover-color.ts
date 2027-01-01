import "server-only";
import sharp from "sharp";

/** Dark enough for white text, as the colors of our own covers in theme.css. */
const LIGHTNESS = 0.43;
/** Calm enough to have a picture beside it, and inside sRGB for every hue once `hexOf` has lowered it. */
const MOST_CHROMA = 0.1;
/** Few pixels are enough for one color. */
const SIDE = 48;
const HUES = 24;

const toLinear = (channel: number) => {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};

/** The a and b of OKLab, from the matrices in CSS Color 4. */
function tintOf(red: number, green: number, blue: number): [a: number, b: number] {
  const [r, g, b] = [red, green, blue].map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** As `#rrggbb`, with less chroma where sRGB has no such color. */
function hexOf(chroma: number, hue: number): string {
  for (let tried = chroma; ; tried = Math.max(0, tried - 0.005)) {
    const [a, b] = [tried * Math.cos(hue), tried * Math.sin(hue)];
    const l = (LIGHTNESS + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (LIGHTNESS - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (LIGHTNESS - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const linear = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
    if (tried > 0 && linear.some((value) => value < 0 || value > 1)) continue;
    const channels = linear.map((value) =>
      Math.round(255 * (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055)),
    );
    return `#${channels.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
  }
}

/**
 * The color to put behind a song with this cover: the hue that the picture has most of, as dark as the others. The
 * average of all pixels would be gray for a picture with two strong colors.
 */
export async function coverColor(picture: Uint8Array): Promise<string> {
  const pixels = await sharp(picture)
    .resize(SIDE, SIDE, { fit: "fill" })
    .toColorspace("srgb")
    .removeAlpha()
    .raw()
    .toBuffer();
  const tints = Array.from({ length: HUES }, () => ({ a: 0, b: 0 }));
  const count = pixels.length / 3;
  for (let start = 0; start < pixels.length; start += 3) {
    const [a, b] = tintOf(pixels[start], pixels[start + 1], pixels[start + 2]);
    const turn = (Math.atan2(b, a) / (2 * Math.PI) + 1) % 1;
    const tint = tints[Math.floor(turn * HUES) % HUES];
    tint.a += a;
    tint.b += b;
  }
  // Each hue with its two neighbors, so that one on the edge between two counts in full.
  const strongest = tints
    .map((tint, index) => {
      const near = [tints.at(index - 1)!, tint, tints[(index + 1) % HUES]];
      const a = near.reduce((sum, { a }) => sum + a, 0);
      const b = near.reduce((sum, { b }) => sum + b, 0);
      return { strength: Math.hypot(a, b), hue: Math.atan2(b, a) };
    })
    .reduce((best, next) => (next.strength > best.strength ? next : best));
  // A small spot of color in a gray picture gives only a hint of it.
  return hexOf(Math.min(MOST_CHROMA, (1.5 * strongest.strength) / count), strongest.hue);
}
