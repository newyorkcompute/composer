import { beatsToBars, type TimeSignature } from "@/lib/project";

export type TransportBeatDigits = {
  bar: string;
  beat: string;
};

/** Bar and beat strings for the transport readout (1-based, zero-padded). */
export function transportBeatDigits(
  projectBeat: number,
  timeSignature: TimeSignature,
): TransportBeatDigits {
  const currentBar = Math.floor(beatsToBars(projectBeat, timeSignature));
  const { beatsPerBar } = timeSignature;
  return {
    bar: String(currentBar + 1).padStart(2, "0"),
    beat: String(Math.floor((projectBeat % beatsPerBar) + 1)).padStart(2, "0"),
  };
}
