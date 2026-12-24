import { MAX_TEMPO, MIN_TEMPO } from "@composer/song";

/** A longer gap than this starts a new count. */
export const TAP_PAUSE_MS = 2000;

/** One bar. Fewer taps give a rough tempo, or come from a stray click. */
const MIN_TAPS = 4;

/** Older taps are forgotten, so the tempo settles as the tapping does. */
const MAX_TAPS = 12;

export function addTap(taps: readonly number[], atMs: number): number[] {
  const previous = taps.at(-1);
  if (previous === undefined || atMs - previous > TAP_PAUSE_MS) return [atMs];
  return [...taps, atMs].slice(-MAX_TAPS);
}

/** The tempo in whole BPM, or null until there are enough taps. */
export function tempoFromTaps(taps: readonly number[]): number | null {
  if (taps.length < MIN_TAPS) return null;
  const averageMs = (taps.at(-1)! - taps[0]!) / (taps.length - 1);
  return Math.min(MAX_TEMPO, Math.max(MIN_TEMPO, Math.round(60_000 / averageMs)));
}
