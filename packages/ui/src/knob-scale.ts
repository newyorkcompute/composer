/** The range of a knob. A wide one that starts above 0, such as 20 to 20,000 Hz, is logarithmic. */
export interface KnobScale {
  min: number;
  max: number;
  step: number;
  /** Where a double-click puts it. */
  default: number;
}

/** One press of an arrow key on an uneven scale: a twentieth of an octave for frequencies. */
const KEY_STEPS = 200;

/** Settings that span this many times their smallest value give each doubling the same room. */
const isLogarithmic = ({ min, max }: KnobScale) => min > 0 && max / min >= 20;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Where a value sits on its knob, from 0 to 1. */
export function valueToPosition(scale: KnobScale, value: number): number {
  const { min, max } = scale;
  return isLogarithmic(scale)
    ? Math.log(value / min) / Math.log(max / min)
    : (value - min) / (max - min);
}

/** The nearest whole step to a place on the knob. */
export function positionToValue(scale: KnobScale, position: number): number {
  const { min, max, step } = scale;
  const at = clamp(position, 0, 1);
  const value = isLogarithmic(scale) ? min * (max / min) ** at : min + at * (max - min);
  // Whole steps leave crumbs such as 0.30000000000000004.
  return clamp(Number((Math.round(value / step) * step).toFixed(6)), min, max);
}

/** The value a number of key presses away. Always at least one step per press. */
export function stepValue(scale: KnobScale, value: number, presses: number): number {
  const byStep = clamp(Number((value + presses * scale.step).toFixed(6)), scale.min, scale.max);
  if (!isLogarithmic(scale)) return byStep;
  const byPosition = positionToValue(scale, valueToPosition(scale, value) + presses / KEY_STEPS);
  return Math.abs(byPosition - value) > Math.abs(byStep - value) ? byPosition : byStep;
}

/** Where the knob's arc starts: at zero, or at the end where the setting does nothing. */
export function restPosition(scale: KnobScale): number {
  if (scale.min <= 0 && scale.max >= 0) return valueToPosition(scale, 0);
  return scale.default === scale.max ? 1 : 0;
}
