const MIN_HZ = 20;
const MAX_HZ = 20_000;

/** Where a frequency sits on a scale that gives every octave the same room, from 0 to 100. */
export const hzToPosition = (hz: number) =>
  (Math.log(hz / MIN_HZ) / Math.log(MAX_HZ / MIN_HZ)) * 100;

export const positionToHz = (position: number) =>
  MIN_HZ * (MAX_HZ / MIN_HZ) ** (Math.min(100, Math.max(0, position)) / 100);
