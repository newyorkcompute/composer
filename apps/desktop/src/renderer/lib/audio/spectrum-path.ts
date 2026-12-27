import { positionToHz } from "@/lib/editor/hz-scale";

export interface Spectrum {
  /** The level of each frequency, from 0 Hz to half the sample rate. */
  db: Float32Array;
  sampleRate: number;
}

const STEPS = 120;
const FLOOR_DB = -85;
const CEILING_DB = -15;
/** Music gets quieter toward the top. Lifting it there makes a balanced track look level. */
const TILT_DB_PER_OCTAVE = 3;

/** The spectrum as a filled SVG path in a box of 100 by 100. */
export function spectrumPath({ db, sampleRate }: Spectrum): string {
  const binHz = sampleRate / 2 / db.length;
  const levelBetween = (fromHz: number, toHz: number) => {
    const from = fromHz / binHz;
    const to = Math.min(db.length - 1, toHz / binHz);
    // Low notes: less than one bin per step, so blend the two around it.
    const low = Math.min(db.length - 2, Math.floor(from));
    const rise = db[low + 1]! - db[low]!;
    // Silence is minus infinity, which can't be blended.
    let level = Number.isFinite(rise)
      ? db[low]! + rise * Math.min(1, from - low)
      : Math.max(db[low]!, db[low + 1]!);
    for (let bin = Math.ceil(from); bin <= to; bin += 1) level = Math.max(level, db[bin]!);
    return level;
  };

  const points: string[] = [];
  for (let step = 0; step <= STEPS; step += 1) {
    const x = (step / STEPS) * 100;
    const hz = positionToHz(x);
    const level =
      levelBetween(hz, positionToHz(x + 100 / STEPS)) + TILT_DB_PER_OCTAVE * Math.log2(hz / 1000);
    const height = (level - FLOOR_DB) / (CEILING_DB - FLOOR_DB);
    // Silence is minus infinity.
    const y = 100 - 100 * Math.min(1, Math.max(0, Number.isFinite(height) ? height : 0));
    points.push(`${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  return `M0 100L${points.join("L")}L100 100Z`;
}
