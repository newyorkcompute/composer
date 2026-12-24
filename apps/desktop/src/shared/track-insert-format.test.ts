import { describe, expect, it } from "vitest";
import { TRACK_INSERT_PARAM_SPECS } from "@composer/desktop/shared/track-inserts";
import { formatTrackInsertParamValue } from "./track-insert-format";

describe("formatTrackInsertParamValue", () => {
  it("formats wet as percent", () => {
    const spec = TRACK_INSERT_PARAM_SPECS.reverb.find((entry) => entry.name === "wet")!;
    expect(formatTrackInsertParamValue(spec, 0.35)).toBe("35%");
  });

  it("formats ratio as X:1", () => {
    const spec = TRACK_INSERT_PARAM_SPECS.compressor.find((entry) => entry.name === "ratio")!;
    expect(formatTrackInsertParamValue(spec, 3)).toBe("3:1");
    expect(formatTrackInsertParamValue(spec, 4.5)).toBe("4.5:1");
  });

  it("formats dB with signed values", () => {
    const gain = TRACK_INSERT_PARAM_SPECS.eq.find((entry) => entry.name === "lowDb")!;
    expect(formatTrackInsertParamValue(gain, 6)).toBe("+6 dB");
    expect(formatTrackInsertParamValue(gain, -3.5)).toBe("-3.5 dB");
    const knee = TRACK_INSERT_PARAM_SPECS.compressor.find((entry) => entry.name === "kneeDb")!;
    expect(formatTrackInsertParamValue(knee, 6)).toBe("6 dB");
  });

  it("formats frequencies in Hz and kHz", () => {
    const hz = TRACK_INSERT_PARAM_SPECS.eq.find((entry) => entry.name === "lowHz")!;
    expect(formatTrackInsertParamValue(hz, 350.4)).toBe("350 Hz");
    expect(formatTrackInsertParamValue(hz, 2500)).toBe("2.5 kHz");
  });

  it("formats sub-0.1 second timings as milliseconds", () => {
    const attack = TRACK_INSERT_PARAM_SPECS.compressor.find(
      (entry) => entry.name === "attackSeconds",
    )!;
    expect(formatTrackInsertParamValue(attack, 0.01)).toBe("10 ms");

    const preDelay = TRACK_INSERT_PARAM_SPECS.reverb.find(
      (entry) => entry.name === "preDelaySeconds",
    )!;
    expect(formatTrackInsertParamValue(preDelay, 0.02)).toBe("20 ms");
  });

  it("formats longer seconds with s suffix", () => {
    const decay = TRACK_INSERT_PARAM_SPECS.reverb.find(
      (entry) => entry.name === "decaySeconds",
    )!;
    expect(formatTrackInsertParamValue(decay, 1.2)).toBe("1.2 s");
  });
});
