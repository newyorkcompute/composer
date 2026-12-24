import type { TimeSignature } from "@composer/song";
import { barAndBeat } from "./zoom";

export type TransportBeatDigits = {
  bar: string;
  beat: string;
};

/** Bar and beat strings for the transport readout (1-based, zero-padded). */
export function transportBeatDigits(
  projectBeat: number,
  timeSignature: TimeSignature,
): TransportBeatDigits {
  const { bar, beat } = barAndBeat(projectBeat, timeSignature);
  return { bar: String(bar).padStart(2, "0"), beat: String(beat).padStart(2, "0") };
}
