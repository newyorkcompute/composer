import type { TrackInsertOf, TrackInsertParams } from "@composer/song/track-inserts";
import { filterResponseDb } from "./filter-response";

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

/** How much the whole EQ lifts or cuts a frequency, in dB. */
export function eqResponseDb(insert: TrackInsertOf<"eq">, atHz: number): number {
  return EQ_BANDS.reduce(
    (total, { type, hz, db, q }) =>
      total + filterResponseDb({ type, hz: insert[hz], db: insert[db], q: q ? insert[q] : 1 }, atHz),
    0,
  );
}
