import { describe, expect, it } from "vitest";
import { computeSpectralCentroidHz } from "./audio-dsp";
import { computeMagnitudeSpectrum } from "./audio-spectrum";
import { DRUM_SAMPLE_RATE, renderDrum } from "./drum-sounds";

const KIT = { kick: 36, snare: 38, clap: 39, closedHat: 42, openHat: 46, tom: 45 };

function brightnessHz(pitch: number): number {
  const spectrum = computeMagnitudeSpectrum(renderDrum(pitch).slice(0, 4096));
  return computeSpectralCentroidHz(spectrum, DRUM_SAMPLE_RATE);
}

/** Seconds until the drum stays 30 dB below its peak. */
function lengthSeconds(pitch: number): number {
  const samples = renderDrum(pitch);
  const peak = Math.max(...samples.map(Math.abs));
  return samples.findLastIndex((sample) => Math.abs(sample) > peak * 0.03) / DRUM_SAMPLE_RATE;
}

describe("renderDrum", () => {
  it("gives each drum its own tone", () => {
    expect(brightnessHz(KIT.kick)).toBeLessThan(600);
    expect(brightnessHz(KIT.clap)).toBeGreaterThan(1000);
    expect(brightnessHz(KIT.snare)).toBeGreaterThan(brightnessHz(KIT.clap) * 1.5);
    expect(brightnessHz(KIT.closedHat)).toBeGreaterThan(brightnessHz(KIT.snare) * 1.3);
  });

  it("lets the open hat ring much longer than the closed hat", () => {
    expect(lengthSeconds(KIT.openHat)).toBeGreaterThan(lengthSeconds(KIT.closedHat) * 4);
  });

  it("tunes other pitches as toms", () => {
    expect(brightnessHz(50)).toBeGreaterThan(brightnessHz(41));
  });

  it.each(Object.entries(KIT))("renders the %s the same every time, without clipping or clicks", (_, pitch) => {
    const samples = renderDrum(pitch);
    expect(renderDrum(pitch)).toEqual(samples);
    expect(Math.max(...samples.map(Math.abs))).toBeLessThan(1);
    expect(Math.abs(samples.at(-1)!)).toBeLessThan(0.001);
  });
});
