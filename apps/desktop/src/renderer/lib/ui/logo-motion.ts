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

/** How far right each slice sits, from 0 at the left edge of the C to 1 at its right edge. */
const SLICE_POSITIONS = Array.from({ length: LOGO_SLICES }, (_, index) => {
  const angle = FIRST_ANGLE + ((index + 0.5) * (LAST_ANGLE - FIRST_ANGLE)) / LOGO_SLICES;
  return (1 + Math.cos(angle)) / (1 + Math.cos(FIRST_ANGLE));
});

const SWEEP_MS = 3200;
/** How much of one wave of light fits across the C. */
const WAVES_ACROSS = 0.7;
const DIMMEST = 0.4;
const FADE_MS = 700;
/** The longest step of one frame, so that the light doesn't jump when the app was busy. */
const LONGEST_STEP_MS = 34;

/** A slow wave of light that crosses the C from left to right. At rest every slice is fully lit. */
export class LogoSweep {
  readonly lights = new Array<number>(LOGO_SLICES).fill(1);
  private elapsedMs = 0;
  /** 0 at rest, 1 once the wave has faded in. */
  private strength = 0;

  /** Move on by `deltaMs`. False once the logo is at rest. */
  advance(isPlaying: boolean, deltaMs: number): boolean {
    const stepMs = Math.min(deltaMs, LONGEST_STEP_MS);
    const fade = isPlaying ? stepMs / FADE_MS : -stepMs / FADE_MS;
    this.strength = Math.min(1, Math.max(0, this.strength + fade));
    this.elapsedMs = this.strength > 0 ? this.elapsedMs + stepMs : 0;
    SLICE_POSITIONS.forEach((position, index) => {
      const phase = this.elapsedMs / SWEEP_MS - position * WAVES_ACROSS;
      const shade = (1 - Math.cos(2 * Math.PI * phase)) / 2;
      this.lights[index] = 1 - (1 - DIMMEST) * this.strength * shade;
    });
    return this.strength > 0;
  }
}
