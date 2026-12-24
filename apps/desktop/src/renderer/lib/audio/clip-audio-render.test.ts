import { describe, expect, it } from "vitest";
import {
  clipAudioRenderKey,
  isOriginalAudio,
  resolveClipAudioRender,
  reverseSamples,
} from "./clip-audio-render";
import {
  generateWaveformPeaks,
  retimeWaveformPeaks,
  reverseWaveformPeaks,
} from "./waveform-peaks";

const movedHit = (to: number) => ({ fileSeconds: 4, tightened: 0, hits: [{ at: 1, to }] });

describe("resolveClipAudioRender", () => {
  it("leaves an unedited clip alone", () => {
    expect(isOriginalAudio(resolveClipAudioRender({}, 120))).toBe(true);
    expect(
      isOriginalAudio(resolveClipAudioRender({ timing: movedHit(1) }, 120)),
    ).toBe(true);
  });

  it("tells apart clips that need different audio from one file", () => {
    const keys = [
      {},
      { pitchSemitones: 3 },
      { pitchSemitones: -3 },
      { reversedFromBeats: 8 },
      { reversedFromBeats: 8, pitchSemitones: 3 },
      { timing: movedHit(1.1) },
      { timing: movedHit(1.2) },
    ].map((fields) => clipAudioRenderKey(resolveClipAudioRender(fields, 120)));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("finds where a reversed clip starts in the file", () => {
    expect(
      resolveClipAudioRender({ reversedFromBeats: 8 }, 120).reversedFromSeconds,
    ).toBe(4);
  });
});

describe("reverseSamples", () => {
  const samples = Float32Array.of(1, 2, 3);

  it("starts at the given length", () => {
    expect([...reverseSamples(samples, 3)]).toEqual([3, 2, 1]);
    expect([...reverseSamples(samples, 2)]).toEqual([2, 1]);
    expect([...samples]).toEqual([1, 2, 3]);
  });

  it("starts with silence past the end", () => {
    expect([...reverseSamples(samples, 5)]).toEqual([0, 0, 3, 2, 1]);
  });
});

describe("reverseWaveformPeaks", () => {
  it("draws what reversed audio would draw", () => {
    const sampleRate = 256;
    const samples = Float32Array.from({ length: 1024 }, (_, i) => i / 1024);
    const forward = generateWaveformPeaks([samples], sampleRate);
    for (const seconds of [4, 6]) {
      const expected = generateWaveformPeaks(
        [reverseSamples(samples, seconds * sampleRate)],
        sampleRate,
      );
      const reversed = reverseWaveformPeaks(forward, seconds);
      expect(reversed.durationSeconds).toBe(seconds);
      expect(reversed.levels[0]).toEqual(expected.levels[0]);
    }
  });
});

describe("retimeWaveformPeaks", () => {
  it("draws a hit where it plays, at the same length", () => {
    const samples = new Float32Array(4096);
    samples[1024] = 1;
    const recorded = generateWaveformPeaks([samples], 1024);
    const moved = retimeWaveformPeaks(recorded, movedHit(2));
    const hitAt = ({ levels }: typeof recorded) => levels[0]!.peaks.indexOf(1);
    expect(hitAt(recorded)).toBe(4 * 2 + 1);
    expect(hitAt(moved)).toBe(8 * 2 + 1);
    expect(moved.levels[0]!.peaks.length).toBe(recorded.levels[0]!.peaks.length);
  });
});
