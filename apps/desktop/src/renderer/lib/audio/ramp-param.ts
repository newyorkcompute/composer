import * as Tone from "tone";

/** How long a changed setting takes to arrive, so a dragged control doesn't click. */
const PARAM_RAMP_SECONDS = 0.02;

export type RampableParam = {
  linearRampTo(value: number, rampTime: number, startTime: number): unknown;
};

/** Straight away: Tone's own "now" is later, to leave room for scheduling. */
export function rampParam(
  param: RampableParam,
  value: number,
  seconds = PARAM_RAMP_SECONDS,
  delaySeconds = 0,
): void {
  param.linearRampTo(value, seconds, Tone.immediate() + delaySeconds);
}
