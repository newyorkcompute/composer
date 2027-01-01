/** One outline, as tall as the song is loud. A silent part keeps a thin line. */
export function waveShape(loudness: number[]): string {
  const step = 1000 / Math.max(1, loudness.length - 1);
  const edge = (side: 1 | -1) =>
    loudness.map((loud, index) => `${Math.round(index * step)} ${50 + side * Math.max(1, loud / 2)}`);
  // Pairs after the first are lines, without an `L` before each.
  return `M${[...edge(-1), ...edge(1).reverse()].join(" ")}Z`;
}
