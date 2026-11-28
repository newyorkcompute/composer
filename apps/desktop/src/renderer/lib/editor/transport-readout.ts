import {
  barPositionAtBeat,
  meterAtBar,
  meterAtBeat,
  type MeterMap,
} from "@composer/desktop/shared/tempo-meter-map";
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

/** Bar/beat readout using the meter map (supports mid-song time signature changes). */
export function transportBeatDigitsFromMeterMap(
  projectBeat: number,
  meterMap: MeterMap,
): TransportBeatDigits {
  const barPos = barPositionAtBeat(meterMap, Math.max(0, projectBeat));
  const barIndex = Math.floor(barPos);
  const meter = meterAtBar(meterMap, barIndex);
  const beatInBar = Math.floor((barPos - barIndex) * meter.beatsPerBar) + 1;
  return {
    bar: String(barIndex + 1).padStart(2, "0"),
    beat: String(Math.min(meter.beatsPerBar, Math.max(1, beatInBar))).padStart(
      2,
      "0",
    ),
  };
}

export function transportTimeSignatureAtBeat(
  projectBeat: number,
  meterMap: MeterMap,
): TimeSignature {
  return meterAtBeat(meterMap, Math.max(0, projectBeat));
}