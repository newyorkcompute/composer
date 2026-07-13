import { describe, expect, it } from "vitest";
import {
  PEAK_BUCKET_SIZES,
  generatePeakLevel,
  generateWaveformPeaks,
  getPeaksForDisplay,
  mergeChannelsToMono,
  selectPeakLevel,
  slicePeaksForWindow,
} from "./waveform-peaks";

const SAMPLE_RATE = 48_000;

function ramp(length: number): Float32Array {
  const samples = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    samples[i] = i / length;
  }
  return samples;
}

function sine(length: number, frequency = 440): Float32Array {
  const samples = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    samples[i] = Math.sin((2 * Math.PI * frequency * i) / SAMPLE_RATE);
  }
  return samples;
}

describe("mergeChannelsToMono", () => {
  it("averages stereo channels sample-by-sample", () => {
    const left = new Float32Array([0, 1, 0.5]);
    const right = new Float32Array([0, 0.5, 1]);
    expect(Array.from(mergeChannelsToMono([left, right]))).toEqual([0, 0.75, 0.75]);
  });

  it("returns empty mono for empty channel lists", () => {
    expect(mergeChannelsToMono([]).length).toBe(0);
    expect(mergeChannelsToMono([new Float32Array(0)]).length).toBe(0);
  });
});

describe("generatePeakLevel", () => {
  it("returns min=max=0 for silent audio", () => {
    const level = generatePeakLevel(new Float32Array(512), 256);
    expect(level.peaks.length).toBe(4);
    expect(level.peaks).toEqual(new Float32Array([0, 0, 0, 0]));
  });

  it("returns min=max=value for constant signal", () => {
    const mono = new Float32Array(300).fill(0.25);
    const level = generatePeakLevel(mono, 100);
    expect(level.peaks.length).toBe(6);
    for (let i = 0; i < level.peaks.length; i += 2) {
      expect(level.peaks[i]).toBe(0.25);
      expect(level.peaks[i + 1]).toBe(0.25);
    }
  });

  it("computes expected min/max for a ramp", () => {
    const mono = ramp(512);
    const level = generatePeakLevel(mono, 256);
    expect(level.peaks[0]).toBeCloseTo(0);
    expect(level.peaks[1]).toBeCloseTo(255 / 512);
    expect(level.peaks[2]).toBeCloseTo(256 / 512);
    expect(level.peaks[3]).toBeCloseTo(511 / 512);
  });

  it("computes expected min/max for a sine wave bucket", () => {
    const mono = sine(256);
    const level = generatePeakLevel(mono, 256);
    expect(level.peaks.length).toBe(2);
    expect(level.peaks[0]).toBeLessThan(0);
    expect(level.peaks[1]).toBeGreaterThan(0);
    expect(level.peaks[0]).toBeCloseTo(Math.min(...mono));
    expect(level.peaks[1]).toBeCloseTo(Math.max(...mono));
  });

  it("handles a shorter final bucket", () => {
    const mono = new Float32Array([1, -1, 0.5]);
    const level = generatePeakLevel(mono, 2);
    expect(level.peaks).toEqual(new Float32Array([-1, 1, 0.5, 0.5]));
  });

  it("does not throw for empty or tiny buffers", () => {
    expect(generatePeakLevel(new Float32Array(0), 256).peaks.length).toBe(0);
    expect(generatePeakLevel(new Float32Array(1), 256).peaks).toEqual(new Float32Array([0, 0]));
  });
});

describe("generateWaveformPeaks", () => {
  it("generates all levels with decreasing peak counts", () => {
    const monoLength = 65_536;
    const peaks = generateWaveformPeaks([ramp(monoLength)], SAMPLE_RATE);

    expect(peaks.channelCount).toBe(1);
    expect(peaks.durationSeconds).toBeCloseTo(monoLength / SAMPLE_RATE);
    expect(peaks.levels.length).toBe(PEAK_BUCKET_SIZES.length);

    let previousPeakCount = Number.POSITIVE_INFINITY;
    for (const level of peaks.levels) {
      const peakCount = level.peaks.length / 2;
      expect(peakCount).toBeLessThanOrEqual(previousPeakCount);
      previousPeakCount = peakCount;
    }
  });

  it("returns no levels for empty audio", () => {
    const peaks = generateWaveformPeaks([], SAMPLE_RATE);
    expect(peaks.levels).toEqual([]);
    expect(peaks.durationSeconds).toBe(0);
    expect(peaks.channelCount).toBe(0);
  });
});

describe("selectPeakLevel", () => {
  const tenSecondPeaks = generateWaveformPeaks([ramp(SAMPLE_RATE * 10)], SAMPLE_RATE);

  it("picks finer levels when zoomed in with many pixels", () => {
    const zoomedIn = selectPeakLevel(tenSecondPeaks, 2_000, 0, 0.05);
    const zoomedOut = selectPeakLevel(tenSecondPeaks, 200, 0, tenSecondPeaks.durationSeconds);
    expect(zoomedIn.samplesPerPeak).toBeLessThan(zoomedOut.samplesPerPeak);
  });

  it("picks coarser levels when zoomed out", () => {
    const fullView = selectPeakLevel(tenSecondPeaks, 200, 0, tenSecondPeaks.durationSeconds);
    expect(fullView.samplesPerPeak).toBeGreaterThan(PEAK_BUCKET_SIZES[0]);
  });

  it("falls back to the finest level when all buckets are too coarse", () => {
    const shortPeaks = generateWaveformPeaks([ramp(128)], SAMPLE_RATE);
    const selected = selectPeakLevel(shortPeaks, 10_000, 0, shortPeaks.durationSeconds);
    expect(selected.samplesPerPeak).toBe(PEAK_BUCKET_SIZES[0]);
  });
});

describe("slicePeaksForWindow", () => {
  const peaks = generateWaveformPeaks([ramp(4096)], SAMPLE_RATE);
  const level = peaks.levels[0]!;

  it("clamps to level bounds and returns the expected slice length", () => {
    const full = slicePeaksForWindow(level, SAMPLE_RATE, 0, peaks.durationSeconds);
    expect(full.length).toBe(level.peaks.length);

    const beforeStart = slicePeaksForWindow(level, SAMPLE_RATE, -1, 0);
    expect(beforeStart.length).toBe(0);

    const afterEnd = slicePeaksForWindow(level, SAMPLE_RATE, peaks.durationSeconds, peaks.durationSeconds + 1);
    expect(afterEnd.length).toBe(0);
  });

  it("returns peaks covering the requested time window", () => {
    const startSeconds = 256 / SAMPLE_RATE;
    const endSeconds = (256 * 3) / SAMPLE_RATE;
    const slice = slicePeaksForWindow(level, SAMPLE_RATE, startSeconds, endSeconds);

    expect(slice.length).toBe(4);
    expect(slice[0]).toBeCloseTo(level.peaks[2]!);
    expect(slice[1]).toBeCloseTo(level.peaks[3]!);
  });
});

describe("getPeaksForDisplay", () => {
  it("selects a level and slices peaks for the visible window", () => {
    const peaks = generateWaveformPeaks([ramp(8192)], SAMPLE_RATE);
    const displayPeaks = getPeaksForDisplay(peaks, 400, 0, peaks.durationSeconds / 4);

    expect(displayPeaks.length).toBeGreaterThan(0);
    expect(displayPeaks.length % 2).toBe(0);
    expect(displayPeaks.length / 2).toBeLessThanOrEqual(400);
  });

  it("handles empty waveform data without throwing", () => {
    const peaks = generateWaveformPeaks([], SAMPLE_RATE);
    expect(getPeaksForDisplay(peaks, 100, 0, 1).length).toBe(0);
  });
});
