/** One of the browser's filters. As in Web Audio, the Q of a cut is in dB and that of a bell is not. */
export type FilterShape =
  | { type: "lowshelf" | "peaking" | "highshelf"; hz: number; db: number; q: number }
  | { type: "lowpass" | "highpass"; hz: number; qDb: number };

/** For drawing only: other rates bend the curve slightly, close to the top of the range. */
const CURVE_SAMPLE_RATE = 48_000;

type Polynomial = readonly [number, number, number];

function magnitudeSquared([a, b, c]: Polynomial, w: number): number {
  const real = a + b * Math.cos(w) + c * Math.cos(2 * w);
  const imaginary = b * Math.sin(w) + c * Math.sin(2 * w);
  return real * real + imaginary * imaginary;
}

/** The formulas in the Web Audio spec, as numerator and denominator. */
function coefficients(filter: FilterShape): readonly [Polynomial, Polynomial] {
  const w0 = (2 * Math.PI * filter.hz) / CURVE_SAMPLE_RATE;
  const cos = Math.cos(w0);
  if ("qDb" in filter) {
    const alpha = Math.sin(w0) / (2 * 10 ** (filter.qDb / 20));
    const middle = filter.type === "lowpass" ? 1 - cos : -(1 + cos);
    const side = Math.abs(middle) / 2;
    return [
      [side, middle, side],
      [1 + alpha, -2 * cos, 1 - alpha],
    ];
  }
  const A = 10 ** (filter.db / 40);
  if (filter.type === "peaking") {
    const alpha = Math.sin(w0) / (2 * filter.q);
    return [
      [1 + alpha * A, -2 * cos, 1 - alpha * A],
      [1 + alpha / A, -2 * cos, 1 - alpha / A],
    ];
  }
  const slope = Math.sqrt(2 * A) * Math.sin(w0);
  const plus = A + 1;
  const minus = (filter.type === "lowshelf" ? 1 : -1) * (A - 1);
  return [
    [
      A * (plus - minus * cos + slope),
      2 * A * (minus - plus * cos),
      A * (plus - minus * cos - slope),
    ],
    [plus + minus * cos + slope, -2 * (minus + plus * cos), plus + minus * cos - slope],
  ];
}

/** How much a filter lifts or cuts a frequency, in dB. */
export function filterResponseDb(filter: FilterShape, atHz: number): number {
  const [numerator, denominator] = coefficients(filter);
  const w = (2 * Math.PI * atHz) / CURVE_SAMPLE_RATE;
  return 10 * Math.log10(magnitudeSquared(numerator, w) / magnitudeSquared(denominator, w));
}
