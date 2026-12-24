import type { TrackInsertParamSpec } from "@composer/song/track-inserts";

export type ParamScale = Pick<TrackInsertParamSpec, "min" | "max" | "step" | "default">;

/** One press of an arrow key on an uneven scale: a twentieth of an octave for frequencies. */
const KEY_STEPS = 200;

/** Settings that span this many times their smallest value give each doubling the same room. */
const isLogarithmic = ({ min, max }: ParamScale) => min > 0 && max / min >= 20;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Where a value sits on its knob, from 0 to 1. */
export function paramToPosition(scale: ParamScale, value: number): number {
  const { min, max } = scale;
  return isLogarithmic(scale)
    ? Math.log(value / min) / Math.log(max / min)
    : (value - min) / (max - min);
}

/** The nearest whole step to a place on the knob. */
export function positionToParam(scale: ParamScale, position: number): number {
  const { min, max, step } = scale;
  const at = clamp(position, 0, 1);
  const value = isLogarithmic(scale) ? min * (max / min) ** at : min + at * (max - min);
  // Whole steps leave crumbs such as 0.30000000000000004.
  return clamp(Number((Math.round(value / step) * step).toFixed(6)), min, max);
}

/** The value a number of key presses away. Always at least one step per press. */
export function stepParam(scale: ParamScale, value: number, presses: number): number {
  const byStep = clamp(Number((value + presses * scale.step).toFixed(6)), scale.min, scale.max);
  if (!isLogarithmic(scale)) return byStep;
  const byPosition = positionToParam(scale, paramToPosition(scale, value) + presses / KEY_STEPS);
  return Math.abs(byPosition - value) > Math.abs(byStep - value) ? byPosition : byStep;
}

/** Where the knob's arc starts: at zero, or at the end where the setting does nothing. */
export function paramRestPosition(scale: ParamScale): number {
  if (scale.min <= 0 && scale.max >= 0) return paramToPosition(scale, 0);
  return scale.default === scale.max ? 1 : 0;
}
