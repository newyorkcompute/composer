/** The C has this many slices at the sizes the app shows it. */
export const LOGO_SLICES = 13;

const CENTER = 50;
const INNER_RADIUS = 20;
const OUTER_RADIUS = 40;
const GAP = 2.7;
/** The C opens to the right, between these angles. */
const FIRST_ANGLE = (40 * Math.PI) / 180;
const LAST_ANGLE = (320 * Math.PI) / 180;

/** Each slice as an SVG path in a box of 100 by 100, from the bottom end of the C to its top. */
export const LOGO_SLICE_PATHS = Array.from({ length: LOGO_SLICES }, (_, index) => {
  const width = (LAST_ANGLE - FIRST_ANGLE) / LOGO_SLICES;
  const start = FIRST_ANGLE + index * width;
  // Half the gap on each side, so that it is equally wide all the way out.
  const inset = (radius: number) => Math.asin(GAP / 2 / radius);
  const point = (radius: number, angle: number) =>
    `${(CENTER + radius * Math.cos(angle)).toFixed(2)} ${(CENTER + radius * Math.sin(angle)).toFixed(2)}`;
  const from = (radius: number) => point(radius, start + (index === 0 ? 0 : inset(radius)));
  const to = (radius: number) =>
    point(radius, start + width - (index === LOGO_SLICES - 1 ? 0 : inset(radius)));
  return (
    `M${from(INNER_RADIUS)}L${from(OUTER_RADIUS)}` +
    `A${OUTER_RADIUS} ${OUTER_RADIUS} 0 0 1 ${to(OUTER_RADIUS)}` +
    `L${to(INNER_RADIUS)}A${INNER_RADIUS} ${INNER_RADIUS} 0 0 0 ${from(INNER_RADIUS)}Z`
  );
});

/** The light of a slice whose band is quiet. At rest every slice is fully lit. */
const DIMMEST = 0.22;
/** Below this the mix counts as silent, and the logo rests. */
const SILENCE_DB = -80;
/** How far below its recent peak a band still lights its slice. */
const RANGE_DB = 32;
const PEAK_FALL_DB_PER_MS = 0.0015;
const RISE_MS = 30;
const FALL_MS = 220;
const SETTLE_MS = 200;

/** Part of the way to a value that is approached in `timeMs`. */
const step = (deltaMs: number, timeMs: number) => 1 - Math.exp(-deltaMs / timeMs);

/** Turns the loudness of the mix into the light of each slice. The shape never changes. */
export class LogoMotion {
  readonly lights = new Array<number>(LOGO_SLICES).fill(1);
  private readonly peaks = new Array<number>(LOGO_SLICES).fill(SILENCE_DB);

  /** Move on by `deltaMs`, toward rest without `bands`. False once the logo is at rest. */
  advance(bands: readonly number[] | null, deltaMs: number): boolean {
    const isSounding = bands !== null && Math.max(...bands) > SILENCE_DB;
    let isMoving = isSounding;
    for (let index = 0; index < LOGO_SLICES; index += 1) {
      const light = this.lights[index]!;
      let target = 1;
      let timeMs = SETTLE_MS;
      if (isSounding) {
        const level = bands[index]!;
        // Every band has a peak of its own, because music gets quieter toward the top.
        const peak = Math.max(level, this.peaks[index]! - PEAK_FALL_DB_PER_MS * deltaMs, SILENCE_DB);
        this.peaks[index] = peak;
        const height = Math.max(0, 1 + (level - peak) / RANGE_DB);
        target = DIMMEST + (1 - DIMMEST) * height;
        timeMs = target > light ? RISE_MS : FALL_MS;
      } else {
        // The next sound may be much quieter, so it starts afresh.
        this.peaks[index] = SILENCE_DB;
      }
      const next = light + (target - light) * step(deltaMs, timeMs);
      const isThere = !isSounding && Math.abs(next - 1) < 0.005;
      this.lights[index] = isThere ? 1 : next;
      if (!isThere) isMoving = true;
    }
    return isMoving;
  }
}
