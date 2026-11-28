import { describe, expect, it } from "vitest";
import {
  createDefaultMeterMap,
  upsertMeterMapPoint,
} from "@composer/desktop/shared/tempo-meter-map";
import {
  transportBeatDigits,
  transportBeatDigitsFromMeterMap,
} from "./transport-readout";

const TIME_SIGNATURE = { beatsPerBar: 4, beatUnit: 4 };

describe("transportBeatDigits", () => {
  it("formats bar and beat at the start of the project", () => {
    expect(transportBeatDigits(0, TIME_SIGNATURE)).toEqual({ bar: "01", beat: "01" });
  });

  it("formats beat within a bar", () => {
    expect(transportBeatDigits(2.5, TIME_SIGNATURE)).toEqual({ bar: "01", beat: "03" });
  });

  it("formats bar rollover", () => {
    expect(transportBeatDigits(4, TIME_SIGNATURE)).toEqual({ bar: "02", beat: "01" });
    expect(transportBeatDigits(7.99, TIME_SIGNATURE)).toEqual({ bar: "02", beat: "04" });
  });

  it("zero-pads single-digit bars and beats", () => {
    expect(transportBeatDigits(40, TIME_SIGNATURE)).toEqual({ bar: "11", beat: "01" });
    expect(transportBeatDigits(9, TIME_SIGNATURE)).toEqual({ bar: "03", beat: "02" });
  });
});

describe("transportBeatDigitsFromMeterMap", () => {
  it("follows meter map bar boundaries", () => {
    let meterMap = createDefaultMeterMap({ beatsPerBar: 4, beatUnit: 4 });
    meterMap = upsertMeterMapPoint(meterMap, {
      bar: 2,
      timeSignature: { beatsPerBar: 3, beatUnit: 4 },
    }).meterMap;
    expect(transportBeatDigitsFromMeterMap(0, meterMap)).toEqual({
      bar: "01",
      beat: "01",
    });
    expect(transportBeatDigitsFromMeterMap(8, meterMap)).toEqual({
      bar: "03",
      beat: "01",
    });
    expect(transportBeatDigitsFromMeterMap(9.5, meterMap)).toEqual({
      bar: "03",
      beat: "02",
    });
  });
});
