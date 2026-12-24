import { TRACK_INSERT_PARAM_SPECS, type TrackInsertOf } from "@composer/song/track-inserts";
import { filterResponseDb } from "./filter-response";

/** The Q, in dB, at which a cut has no bump of its own. */
export const FLAT_CUT_Q_DB = -3;

const [lowCutSpec, highCutSpec] = TRACK_INSERT_PARAM_SPECS.filter;
export const LOW_CUT_OPEN_HZ = lowCutSpec.default;
export const HIGH_CUT_OPEN_HZ = highCutSpec.default;

/** Resonance comes in over this much of the range next to fully open. */
export const RESONANCE_FADE_OCTAVES = 0.25;

/** A cut that is fully open has no resonance, or it would boost rumble or hiss. */
export function cutQ(hz: number, openHz: number, resonanceDb: number): number {
  const octavesClosed = Math.abs(Math.log2(hz / openHz));
  return FLAT_CUT_Q_DB + resonanceDb * Math.min(1, octavesClosed / RESONANCE_FADE_OCTAVES);
}

/** How much the filter device lifts or cuts a frequency, in dB. */
export function filterDeviceResponseDb(
  { lowCutHz, highCutHz, resonanceDb }: TrackInsertOf<"filter">,
  atHz: number,
): number {
  const lowCut = { hz: lowCutHz, qDb: cutQ(lowCutHz, LOW_CUT_OPEN_HZ, resonanceDb) };
  const highCut = { hz: highCutHz, qDb: cutQ(highCutHz, HIGH_CUT_OPEN_HZ, resonanceDb) };
  return (
    filterResponseDb({ type: "highpass", ...lowCut }, atHz) +
    filterResponseDb({ type: "lowpass", ...highCut }, atHz)
  );
}
