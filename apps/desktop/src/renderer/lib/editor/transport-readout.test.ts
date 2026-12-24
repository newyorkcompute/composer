import { describe, expect, it } from "vitest";
import { transportBeatDigits } from "./transport-readout";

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

  it("counts eighth notes in 6/8 and 7/8", () => {
    expect(transportBeatDigits(3.5, { beatsPerBar: 6, beatUnit: 8 })).toEqual({ bar: "02", beat: "02" });
    expect(transportBeatDigits(3.5, { beatsPerBar: 7, beatUnit: 8 })).toEqual({ bar: "02", beat: "01" });
  });

  it("zero-pads single-digit bars and beats", () => {
    expect(transportBeatDigits(40, TIME_SIGNATURE)).toEqual({ bar: "11", beat: "01" });
    expect(transportBeatDigits(9, TIME_SIGNATURE)).toEqual({ bar: "03", beat: "02" });
  });
});
