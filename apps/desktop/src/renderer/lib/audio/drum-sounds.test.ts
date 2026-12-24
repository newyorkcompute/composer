import { describe, expect, it } from "vitest";
import { computeSpectralCentroidHz } from "@composer/listen/audio-dsp";
import { computeMagnitudeSpectrum } from "@composer/listen/audio-spectrum";
import { detectChords } from "@composer/listen/chord-detection";
import { detectKey } from "@composer/listen/key-detection";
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

/** Eight seconds of kick, snare and hat, at `DRUM_SAMPLE_RATE`. */
function drumLoop(): Float32Array {
  const loop = new Float32Array(DRUM_SAMPLE_RATE * 8);
  const mix = (sound: Float32Array, seconds: number) => {
    const start = Math.round(seconds * DRUM_SAMPLE_RATE);
    for (let i = 0; i < sound.length && start + i < loop.length; i += 1) {
      loop[start + i]! += sound[i]!;
    }
  };
  const [kick, snare, hat] = [36, 38, 42].map((pitch) => renderDrum(pitch));
  for (let beat = 0; beat < 16; beat += 1) {
    mix(beat % 2 === 0 ? kick! : snare!, beat / 2);
    mix(hat!, beat / 2 + 0.25);
  }
  return loop;
}

describe("a drum loop", () => {
  it("has no chords and no key", async () => {
    expect(await detectChords(drumLoop(), DRUM_SAMPLE_RATE)).toBeNull();
    expect(await detectKey(drumLoop(), DRUM_SAMPLE_RATE)).toBeNull();
  });
});
