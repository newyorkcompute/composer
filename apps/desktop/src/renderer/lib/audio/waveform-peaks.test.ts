import { describe, expect, it, vi } from "vitest";
import {
  PEAK_BUCKET_SIZES,
  PEAK_GENERATION_CHUNK_SIZE,
  buildPeakPyramidFromFinest,
  downsamplePeakLevel,
  generatePeakLevel,
  generatePeakLevelFromChannels,
  generateWaveformPeaks,
  generateWaveformPeaksAsync,
  getPeaksForDisplay,
  mergeChannelsToMono,
  selectPeakLevel,
  slicePeaksForWindow,
  downsampleMono,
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

describe("generatePeakLevelFromChannels", () => {
  it("preserves extrema for out-of-phase stereo instead of averaging to silence", () => {
    const left = new Float32Array([1, 0.5, -0.25]);
    const right = new Float32Array([-1, -0.5, 0.25]);
    const level = generatePeakLevelFromChannels([left, right], 1);

    expect(level.peaks).toEqual(new Float32Array([-1, 1, -0.5, 0.5, -0.25, 0.25]));
  });

  it("matches mono peak generation for a single channel", () => {
    const mono = ramp(512);
    const fromChannels = generatePeakLevelFromChannels([mono], 256);
    const fromMono = generatePeakLevel(mono, 256);
    expect(Array.from(fromChannels.peaks)).toEqual(Array.from(fromMono.peaks));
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

describe("downsamplePeakLevel", () => {
  function directLevels(channelData: Float32Array[]) {
    return PEAK_BUCKET_SIZES.map((samplesPerPeak) =>
      generatePeakLevelFromChannels(channelData, samplesPerPeak),
    );
  }

  function pyramidLevels(channelData: Float32Array[]) {
    const finest = generatePeakLevelFromChannels(channelData, PEAK_BUCKET_SIZES[0]!);
    return buildPeakPyramidFromFinest(finest);
  }

  function expectLevelsEquivalent(
    actual: ReturnType<typeof pyramidLevels>,
    expected: ReturnType<typeof directLevels>,
  ) {
    expect(actual.length).toBe(expected.length);
    for (let levelIndex = 0; levelIndex < expected.length; levelIndex += 1) {
      const actualLevel = actual[levelIndex]!;
      const expectedLevel = expected[levelIndex]!;
      expect(actualLevel.samplesPerPeak).toBe(expectedLevel.samplesPerPeak);
      expect(actualLevel.peaks.length).toBe(expectedLevel.peaks.length);
      for (let i = 0; i < expectedLevel.peaks.length; i += 1) {
        expect(actualLevel.peaks[i]).toBeCloseTo(expectedLevel.peaks[i]!, 6);
      }
    }
  }

  it("matches direct channel scans for mono ramps", () => {
    const channelData = [ramp(65_536)];
    expectLevelsEquivalent(pyramidLevels(channelData), directLevels(channelData));
  });

  it("matches direct channel scans for stereo extrema", () => {
    const left = sine(16_384, 220);
    const right = sine(16_384, 330);
    const channelData = [left, right];
    expectLevelsEquivalent(pyramidLevels(channelData), directLevels(channelData));
  });

  it("matches direct channel scans when the final bucket is partial", () => {
    const channelData = [ramp(300)];
    expectLevelsEquivalent(pyramidLevels(channelData), directLevels(channelData));
  });

  it("merges four adjacent fine peaks into one coarse peak", () => {
    const fine = generatePeakLevel(ramp(1024), 256);
    const coarse = downsamplePeakLevel(fine, 1024);
    const direct = generatePeakLevel(ramp(1024), 1024);

    expect(Array.from(coarse.peaks)).toEqual(Array.from(direct.peaks));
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

  it("uses channel extrema for stereo peaks", () => {
    const left = new Float32Array(256).fill(1);
    const right = new Float32Array(256).fill(-1);
    const peaks = generateWaveformPeaks([left, right], SAMPLE_RATE);
    const finest = peaks.levels[0]!;
    expect(finest.peaks[0]).toBe(-1);
    expect(finest.peaks[1]).toBe(1);
  });
});

describe("generateWaveformPeaksAsync", () => {
  it("yields cooperatively between chunks", async () => {
    const channel = ramp(PEAK_GENERATION_CHUNK_SIZE * 4);
    const yields: number[] = [];
    let progressCalls = 0;

    await generateWaveformPeaksAsync([channel], SAMPLE_RATE, {
      yieldEveryPeaks: 2,
      scheduleYield: async () => {
        yields.push(yields.length);
      },
      onProgress: () => {
        progressCalls += 1;
      },
    });

    expect(yields.length).toBeGreaterThan(0);
    expect(progressCalls).toBe(PEAK_BUCKET_SIZES.length);
  });

  it("aborts when shouldAbort returns true", async () => {
    const channel = ramp(4096);
    const shouldAbort = vi
      .fn()
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(false)
      .mockReturnValue(true);

    await expect(
      generateWaveformPeaksAsync([channel], SAMPLE_RATE, {
        yieldEveryPeaks: 1,
        scheduleYield: async () => undefined,
        shouldAbort,
      }),
    ).rejects.toThrow("Peak generation aborted");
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

describe("downsampleMono", () => {
  it("uses box averaging instead of nearest-neighbor pick", () => {
    const mono = new Float32Array([1, 0, 1, 0, 1, 0, 1, 0]);
    const down = downsampleMono(mono, 8, 2);
    expect(down.length).toBe(2);
    expect(down[0]).toBeCloseTo(0.5, 5);
    expect(down[1]).toBeCloseTo(0.5, 5);
  });
});
