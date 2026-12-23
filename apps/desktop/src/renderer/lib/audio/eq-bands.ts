import type { TrackInsertOf, TrackInsertParams } from "@composer/desktop/shared/track-inserts";

type EqParam = keyof TrackInsertParams<"eq">;

export interface EqBand {
  type: "lowshelf" | "peaking" | "highshelf";
  label: string;
  hz: EqParam;
  db: EqParam;
  /** Shelves have a fixed slope. */
  q: EqParam | null;
}

/** The EQ's four bands, low to high. The sound and the drawn curve both read these. */
export const EQ_BANDS: readonly EqBand[] = [
  { type: "lowshelf", label: "Low shelf", hz: "lowHz", db: "lowDb", q: null },
  { type: "peaking", label: "Low mid", hz: "lowMidHz", db: "lowMidDb", q: "lowMidQ" },
  { type: "peaking", label: "High mid", hz: "highMidHz", db: "highMidDb", q: "highMidQ" },
  { type: "highshelf", label: "High shelf", hz: "highHz", db: "highDb", q: null },
];

/** For drawing only: other rates bend the curve slightly, close to the top of the range. */
const CURVE_SAMPLE_RATE = 48_000;

type Polynomial = readonly [number, number, number];

function magnitudeSquared([a, b, c]: Polynomial, w: number): number {
  const real = a + b * Math.cos(w) + c * Math.cos(2 * w);
  const imaginary = b * Math.sin(w) + c * Math.sin(2 * w);
  return real * real + imaginary * imaginary;
}

/** The gain of one band at a frequency, from the filter formulas in the Web Audio spec. */
function bandResponseDb(
  type: EqBand["type"],
  bandHz: number,
  db: number,
  q: number,
  atHz: number,
): number {
  const A = 10 ** (db / 40);
  const w0 = (2 * Math.PI * bandHz) / CURVE_SAMPLE_RATE;
  const cos = Math.cos(w0);
  let numerator: Polynomial;
  let denominator: Polynomial;
  if (type === "peaking") {
    const alpha = Math.sin(w0) / (2 * q);
    numerator = [1 + alpha * A, -2 * cos, 1 - alpha * A];
    denominator = [1 + alpha / A, -2 * cos, 1 - alpha / A];
  } else {
    const side = type === "lowshelf" ? 1 : -1;
    const slope = Math.sqrt(2 * A) * Math.sin(w0);
    const plus = A + 1;
    const minus = side * (A - 1);
    numerator = [
      A * (plus - minus * cos + slope),
      2 * A * (minus - plus * cos),
      A * (plus - minus * cos - slope),
    ];
    denominator = [
      plus + minus * cos + slope,
      -2 * (minus + plus * cos),
      plus + minus * cos - slope,
    ];
  }
  const w = (2 * Math.PI * atHz) / CURVE_SAMPLE_RATE;
  return 10 * Math.log10(magnitudeSquared(numerator, w) / magnitudeSquared(denominator, w));
}

/** How much the whole EQ lifts or cuts a frequency, in dB. */
export function eqResponseDb(insert: TrackInsertOf<"eq">, atHz: number): number {
  return EQ_BANDS.reduce(
    (total, { type, hz, db, q }) =>
      total + bandResponseDb(type, insert[hz], insert[db], q ? insert[q] : 1, atHz),
    0,
  );
}
