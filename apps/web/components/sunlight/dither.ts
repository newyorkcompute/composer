/** An 8 by 8 pattern that turns gray into evenly spread dots. */
const BAYER = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28,
  52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7,
  39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
];

/** From 0 to 1. A dot shows where the picture is stronger than this. */
export function ditherLimit(x: number, y: number) {
  return (BAYER[(y & 7) * 8 + (x & 7)]! + 0.5) / 64;
}

export function smoothStep(from: number, to: number, value: number) {
  const part = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return part * part * (3 - 2 * part);
}

interface DitherOptions {
  columns: number;
  rows: number;
  /** The row where the picture starts. The rows above it are for the notes. */
  top: number;
  pictureRows: number;
  isWide: boolean;
  isLight: boolean;
  /** The color of the dark dots on a light page. */
  ink: string;
  /** The sides scatter into loose dots. Without it they run to the edges of the window. */
  fadesSides: boolean;
}

/** Turns the picture into dots, at one pixel each. Nothing is drawn between them. */
export function ditherPicture(picture: HTMLImageElement, options: DitherOptions) {
  const { columns, rows, top, pictureRows, isWide, isLight, ink, fadesSides } = options;
  const canvas = document.createElement("canvas");
  canvas.width = columns;
  canvas.height = rows;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  const inkColor = readColor(context, ink);
  context.imageSmoothingQuality = "high";
  context.drawImage(picture, 0, top, columns, pictureRows);

  const image = context.getImageData(0, 0, columns, rows);
  const pixels = image.data;
  const random = randomNumbers(11);
  // On a phone the words are right above, so the top third of the picture stays empty.
  const firstRow = isWide ? 0 : 0.34;
  const sides = Array.from({ length: columns }, (_, x) => {
    if (!fadesSides) return 1;
    const across = x / columns;
    const left = smoothStep(0.02, isWide ? 0.5 : 0.2, across);
    return left * (1 - smoothStep(isWide ? 0.66 : 0.8, 0.99, across));
  });
  // There are so many dots that this makes no views or lists for those that don't show.
  for (let y = Math.max(0, top); y < rows; y++) {
    const down = ((y - top) / pictureRows - firstRow) / (1 - firstRow);
    const fade = smoothStep(0, isWide ? 0.3 : 0.24, down) * (1 - smoothStep(0.84, 1, down));
    for (let x = 0; x < columns; x++) {
      const strength = fade * sides[x]!;
      // Loose dots at the edges instead of a hard end.
      const isShown = strength >= 0.97 || (strength >= 0.01 && random() <= strength ** 0.8);
      const at = (y * columns + x) * 4;
      const limit = ditherLimit(x, y);
      const dot =
        isShown && (isLight ? dotOnLight(pixels, at, limit, inkColor) : dotOnDark(pixels, at, limit));
      pixels[at] = dot ? dot[0] : 0;
      pixels[at + 1] = dot ? dot[1] : 0;
      pixels[at + 2] = dot ? dot[2] : 0;
      pixels[at + 3] = dot ? 255 : 0;
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

type Color = [red: number, green: number, blue: number];

/** On a dark page the dots are the light in the picture. */
function dotOnDark(pixels: Uint8ClampedArray, at: number, limit: number): Color | null {
  const { color, lightness, strongest } = readPixel(pixels, at);
  if (lightness ** 1.3 * 1.05 <= limit) return null;
  const gain = ((0.62 + 0.38 * lightness) / strongest) * 0.9;
  return mapColor(color, (part) => part * gain + 0.09 * lightness);
}

/** On a light page they are its shadows, and the color of its light between them. */
function dotOnLight(pixels: Uint8ClampedArray, at: number, limit: number, ink: Color): Color | null {
  const { color, lightness, strongest } = readPixel(pixels, at);
  const shadow = (1 - Math.min(1, lightness * 1.1)) ** 1.7 * 0.96;
  if (shadow > limit) return ink;
  const saturation = (strongest - Math.min(color[0], color[1], color[2])) / strongest;
  const tint = Math.min(1, saturation * 1.5) * (0.25 + 0.75 * lightness) * 0.8;
  if (tint <= 1 - limit) return null;
  return mapColor(color, (part) => ((part * 0.93) / strongest) ** 1.5);
}

function readPixel(pixels: Uint8ClampedArray, at: number) {
  const color: Color = [pixels[at]! / 255, pixels[at + 1]! / 255, pixels[at + 2]! / 255];
  return {
    color,
    lightness: Math.min(1, (color[0] * 0.3 + color[1] * 0.55 + color[2] * 0.15) * 0.98),
    strongest: Math.max(color[0], color[1], color[2], 0.02),
  };
}

/** From parts of 0 to 1 to parts of 0 to 255. */
function mapColor([red, green, blue]: Color, change: (part: number) => number): Color {
  return [change(red) * 255, change(green) * 255, change(blue) * 255];
}

/** The red, green and blue of a color token. */
function readColor(context: CanvasRenderingContext2D, color: string): Color {
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
  context.clearRect(0, 0, 1, 1);
  return [red!, green!, blue!];
}

/** The same numbers on every visit, so that the picture doesn't change when it is drawn again. */
export function randomNumbers(seed: number) {
  let last = seed;
  return () => (last = (last * 16807) % 2147483647) / 2147483647;
}
