import { describe, expect, it } from "vitest";
import { TRACK_INSERT_PARAM_SPECS } from "./track-inserts";
import { formatTrackInsertParamValue, parseTrackInsertParamValue } from "./track-insert-format";

describe("formatTrackInsertParamValue", () => {
  it("formats wet as percent", () => {
    const spec = TRACK_INSERT_PARAM_SPECS.reverb.find((entry) => entry.name === "wet")!;
    expect(formatTrackInsertParamValue(spec, 0.35)).toBe("35%");
  });

  it("says whether a switch is on", () => {
    const mono = TRACK_INSERT_PARAM_SPECS.utility.find((entry) => entry.name === "mono")!;
    expect(formatTrackInsertParamValue(mono, 1)).toBe("on");
    expect(formatTrackInsertParamValue(mono, 0)).toBe("off");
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
    const rate = TRACK_INSERT_PARAM_SPECS.flanger[0];
    expect(formatTrackInsertParamValue(rate, 0.25)).toBe("0.25 Hz");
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

describe("parseTrackInsertParamValue", () => {
  const hz = { unit: "Hz", min: 20, max: 20_000 } as const;
  const seconds = { unit: "s", min: 0.001, max: 1 } as const;
  const share = { unit: "%", min: 0, max: 1 } as const;
  const beats = { unit: "beats", min: 0.25, max: 2 } as const;
  const dB = { unit: "dB", min: -12, max: 12 } as const;
  const mono = { unit: "switch", min: 0, max: 1 } as const;

  it.each([
    [hz, "3.2k", 100, 3200],
    [hz, "3,2 kHz", 100, 3200],
    [hz, "440", 100, 440],
    [seconds, "20 ms", 0.5, 0.02],
    [seconds, "20", 0.01, 0.02],
    [seconds, "0.4", 0.5, 0.4],
    [share, "35%", 0, 0.35],
    [beats, "1/8 dotted", 1, 0.75],
    [dB, "-3.5 dB", 0, -3.5],
    [mono, "on", 0, 1],
    [mono, "0", 1, 0],
  ])("reads %o %s", (spec, text, shown, value) => {
    expect(parseTrackInsertParamValue(spec, text, shown)).toBeCloseTo(value);
  });

  it("stays in range, and turns down what is not a number", () => {
    expect(parseTrackInsertParamValue(dB, "40", 0)).toBe(12);
    expect(parseTrackInsertParamValue(dB, "loud", 0)).toBeNull();
    expect(parseTrackInsertParamValue(dB, "", 0)).toBeNull();
  });

  it("reads back what the format wrote", () => {
    for (const spec of Object.values(TRACK_INSERT_PARAM_SPECS).flat()) {
      const text = formatTrackInsertParamValue(spec, spec.default);
      const read = parseTrackInsertParamValue(spec, text, spec.default);
      // `toBeCloseTo` takes null for 0.
      expect(read).not.toBeNull();
      expect(read).toBeCloseTo(spec.default);
    }
  });
});
