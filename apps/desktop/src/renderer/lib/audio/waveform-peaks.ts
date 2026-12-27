/** Pure min/max waveform peak generation for multi-resolution display. */

import type { ClipTiming } from "@composer/song/clip-timing-schema";
import { recordedAt } from "@composer/song/clip-timing";

export type WaveformPeakLevel = {
  samplesPerPeak: number;
  /** Interleaved min/max pairs: length = peakCount * 2 */
  peaks: Float32Array;
};

export type WaveformPeaks = {
  /** Sample rate of the source audio */
  sampleRate: number;
  /** Duration in seconds */
  durationSeconds: number;
  /** Number of source channels merged into peaks */
  channelCount: number;
  /**
   * Multi-resolution peak levels. levels[i] has roughly
   * samplesPerPeak = PEAK_BUCKET_SIZES[i] source samples per peak.
   * Each level is a Float32Array of interleaved [min, max, min, max, ...]
   */
  levels: readonly WaveformPeakLevel[];
  /** Where in the file the audio at a given time comes from, if it was moved or reversed. */
  fileSecondsAt?: (seconds: number) => number;
};

/**
 * Bucket sizes (source samples per peak) from fine to coarse. The finest one lets a single
 * hit fill the clip editor without steps. All of them together take about 2 MB per minute of audio.
 */
export const PEAK_BUCKET_SIZES = [16, 64, 256, 1024, 4096, 16384, 65536] as const;

/** Peaks processed per cooperative yield slice within a single level. */
export const PEAK_GENERATION_CHUNK_SIZE = 8192;

export type GenerateWaveformPeaksOptions = {
  yieldEveryPeaks?: number;
  scheduleYield?: () => Promise<void>;
  shouldAbort?: () => boolean;
  onProgress?: (completedLevels: number, totalLevels: number) => void;
};

function defaultScheduleYield(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback !== "undefined") {
      requestIdleCallback(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

export function generatePeakLevel(mono: Float32Array, samplesPerPeak: number): WaveformPeakLevel {
  if (mono.length === 0 || samplesPerPeak <= 0) {
    return { samplesPerPeak, peaks: new Float32Array(0) };
  }

  const peakCount = Math.ceil(mono.length / samplesPerPeak);
  const peaks = new Float32Array(peakCount * 2);

  for (let peakIndex = 0; peakIndex < peakCount; peakIndex += 1) {
    const start = peakIndex * samplesPerPeak;
    const end = Math.min(start + samplesPerPeak, mono.length);

    let min = mono[start] ?? 0;
    let max = mono[start] ?? 0;

    for (let sampleIndex = start + 1; sampleIndex < end; sampleIndex += 1) {
      const sample = mono[sampleIndex] ?? 0;
      if (sample < min) min = sample;
      if (sample > max) max = sample;
    }

    peaks[peakIndex * 2] = min;
    peaks[peakIndex * 2 + 1] = max;
  }

  return { samplesPerPeak, peaks };
}

/**
 * Compute min/max peaks across all channels without phase-canceling averaging.
 * For each source sample index, extrema are taken over every channel's value.
 */
/**
 * Build a coarser peak level by merging groups of adjacent fine peaks.
 * Each coarse bucket spans `coarseSamplesPerPeak / fine.samplesPerPeak` fine peaks.
 */
export function downsamplePeakLevel(
  fine: WaveformPeakLevel,
  coarseSamplesPerPeak: number,
): WaveformPeakLevel {
  if (fine.peaks.length === 0 || coarseSamplesPerPeak <= 0) {
    return { samplesPerPeak: coarseSamplesPerPeak, peaks: new Float32Array(0) };
  }

  if (coarseSamplesPerPeak <= fine.samplesPerPeak) {
    return { samplesPerPeak: coarseSamplesPerPeak, peaks: fine.peaks.slice() };
  }

  const ratio = coarseSamplesPerPeak / fine.samplesPerPeak;
  if (!Number.isInteger(ratio) || ratio < 1) {
    throw new Error(
      `coarseSamplesPerPeak (${coarseSamplesPerPeak}) must be an integer multiple of fine.samplesPerPeak (${fine.samplesPerPeak})`,
    );
  }

  const finePeakCount = fine.peaks.length / 2;
  const coarsePeakCount = Math.ceil(finePeakCount / ratio);
  const peaks = new Float32Array(coarsePeakCount * 2);

  for (let coarseIndex = 0; coarseIndex < coarsePeakCount; coarseIndex += 1) {
    const startFine = coarseIndex * ratio;
    const endFine = Math.min(startFine + ratio, finePeakCount);

    let min = fine.peaks[startFine * 2] ?? 0;
    let max = fine.peaks[startFine * 2 + 1] ?? 0;

    for (let fineIndex = startFine + 1; fineIndex < endFine; fineIndex += 1) {
      const fineMin = fine.peaks[fineIndex * 2] ?? 0;
      const fineMax = fine.peaks[fineIndex * 2 + 1] ?? 0;
      if (fineMin < min) min = fineMin;
      if (fineMax > max) max = fineMax;
    }

    peaks[coarseIndex * 2] = min;
    peaks[coarseIndex * 2 + 1] = max;
  }

  return { samplesPerPeak: coarseSamplesPerPeak, peaks };
}

export async function downsamplePeakLevelAsync(
  fine: WaveformPeakLevel,
  coarseSamplesPerPeak: number,
  options?: GenerateWaveformPeaksOptions,
): Promise<WaveformPeakLevel> {
  const yieldEveryPeaks = options?.yieldEveryPeaks ?? PEAK_GENERATION_CHUNK_SIZE;
  const scheduleYield = options?.scheduleYield ?? defaultScheduleYield;
  const shouldAbort = options?.shouldAbort ?? (() => false);

  if (fine.peaks.length === 0 || coarseSamplesPerPeak <= 0) {
    return { samplesPerPeak: coarseSamplesPerPeak, peaks: new Float32Array(0) };
  }

  if (coarseSamplesPerPeak <= fine.samplesPerPeak) {
    return { samplesPerPeak: coarseSamplesPerPeak, peaks: fine.peaks.slice() };
  }

  const ratio = coarseSamplesPerPeak / fine.samplesPerPeak;
  if (!Number.isInteger(ratio) || ratio < 1) {
    throw new Error(
      `coarseSamplesPerPeak (${coarseSamplesPerPeak}) must be an integer multiple of fine.samplesPerPeak (${fine.samplesPerPeak})`,
    );
  }

  const finePeakCount = fine.peaks.length / 2;
  const coarsePeakCount = Math.ceil(finePeakCount / ratio);
  const peaks = new Float32Array(coarsePeakCount * 2);

  for (let coarseIndex = 0; coarseIndex < coarsePeakCount; coarseIndex += 1) {
    if (shouldAbort()) {
      throw new Error("Peak generation aborted");
    }

    const startFine = coarseIndex * ratio;
    const endFine = Math.min(startFine + ratio, finePeakCount);

    let min = fine.peaks[startFine * 2] ?? 0;
    let max = fine.peaks[startFine * 2 + 1] ?? 0;

    for (let fineIndex = startFine + 1; fineIndex < endFine; fineIndex += 1) {
      const fineMin = fine.peaks[fineIndex * 2] ?? 0;
      const fineMax = fine.peaks[fineIndex * 2 + 1] ?? 0;
      if (fineMin < min) min = fineMin;
      if (fineMax > max) max = fineMax;
    }

    peaks[coarseIndex * 2] = min;
    peaks[coarseIndex * 2 + 1] = max;

    if (coarseIndex > 0 && coarseIndex % yieldEveryPeaks === 0) {
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- cooperative yield keeps peak downsampling off the main thread
      await scheduleYield();
      if (shouldAbort()) {
        throw new Error("Peak generation aborted");
      }
    }
  }

  return { samplesPerPeak: coarseSamplesPerPeak, peaks };
}

export function buildPeakPyramidFromFinest(
  finest: WaveformPeakLevel,
  bucketSizes: readonly number[] = PEAK_BUCKET_SIZES,
): WaveformPeakLevel[] {
  if (finest.peaks.length === 0) {
    return [];
  }

  const levels: WaveformPeakLevel[] = [finest];
  for (let index = 1; index < bucketSizes.length; index += 1) {
    const coarseSamplesPerPeak = bucketSizes[index]!;
    levels.push(downsamplePeakLevel(levels[index - 1]!, coarseSamplesPerPeak));
  }
  return levels;
}

export async function buildPeakPyramidFromFinestAsync(
  finest: WaveformPeakLevel,
  options?: GenerateWaveformPeaksOptions,
  bucketSizes: readonly number[] = PEAK_BUCKET_SIZES,
): Promise<WaveformPeakLevel[]> {
  if (finest.peaks.length === 0) {
    return [];
  }

  const levels: WaveformPeakLevel[] = [finest];
  for (let index = 1; index < bucketSizes.length; index += 1) {
    if (options?.shouldAbort?.()) {
      throw new Error("Peak generation aborted");
    }

    const coarseSamplesPerPeak = bucketSizes[index]!;
    levels.push(
      await downsamplePeakLevelAsync(levels[index - 1]!, coarseSamplesPerPeak, options),
    );
    options?.onProgress?.(index + 1, bucketSizes.length);
    await (options?.scheduleYield ?? defaultScheduleYield)();
  }
  return levels;
}

export function generatePeakLevelFromChannels(
  channelData: Float32Array[],
  samplesPerPeak: number,
): WaveformPeakLevel {
  if (channelData.length === 0 || samplesPerPeak <= 0) {
    return { samplesPerPeak, peaks: new Float32Array(0) };
  }

  const length = channelData.reduce((max, channel) => Math.max(max, channel.length), 0);
  if (length === 0) {
    return { samplesPerPeak, peaks: new Float32Array(0) };
  }

  const peakCount = Math.ceil(length / samplesPerPeak);
  const peaks = new Float32Array(peakCount * 2);

  for (let peakIndex = 0; peakIndex < peakCount; peakIndex += 1) {
    const start = peakIndex * samplesPerPeak;
    const end = Math.min(start + samplesPerPeak, length);

    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;

    for (let sampleIndex = start; sampleIndex < end; sampleIndex += 1) {
      for (let channelIndex = 0; channelIndex < channelData.length; channelIndex += 1) {
        const sample = channelData[channelIndex]?.[sampleIndex] ?? 0;
        if (sample < min) min = sample;
        if (sample > max) max = sample;
      }
    }

    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      min = 0;
      max = 0;
    }

    peaks[peakIndex * 2] = min;
    peaks[peakIndex * 2 + 1] = max;
  }

  return { samplesPerPeak, peaks };
}

export async function generatePeakLevelFromChannelsAsync(
  channelData: Float32Array[],
  samplesPerPeak: number,
  options?: GenerateWaveformPeaksOptions,
): Promise<WaveformPeakLevel> {
  const yieldEveryPeaks = options?.yieldEveryPeaks ?? PEAK_GENERATION_CHUNK_SIZE;
  const scheduleYield = options?.scheduleYield ?? defaultScheduleYield;
  const shouldAbort = options?.shouldAbort ?? (() => false);

  if (channelData.length === 0 || samplesPerPeak <= 0) {
    return { samplesPerPeak, peaks: new Float32Array(0) };
  }

  const length = channelData.reduce((max, channel) => Math.max(max, channel.length), 0);
  if (length === 0) {
    return { samplesPerPeak, peaks: new Float32Array(0) };
  }

  const peakCount = Math.ceil(length / samplesPerPeak);
  const peaks = new Float32Array(peakCount * 2);

  for (let peakIndex = 0; peakIndex < peakCount; peakIndex += 1) {
    if (shouldAbort()) {
      throw new Error("Peak generation aborted");
    }

    const start = peakIndex * samplesPerPeak;
    const end = Math.min(start + samplesPerPeak, length);

    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;

    for (let sampleIndex = start; sampleIndex < end; sampleIndex += 1) {
      for (let channelIndex = 0; channelIndex < channelData.length; channelIndex += 1) {
        const sample = channelData[channelIndex]?.[sampleIndex] ?? 0;
        if (sample < min) min = sample;
        if (sample > max) max = sample;
      }
    }

    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      min = 0;
      max = 0;
    }

    peaks[peakIndex * 2] = min;
    peaks[peakIndex * 2 + 1] = max;

    if (peakIndex > 0 && peakIndex % yieldEveryPeaks === 0) {
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- cooperative yield keeps peak generation off the main thread
      await scheduleYield();
      if (shouldAbort()) {
        throw new Error("Peak generation aborted");
      }
    }
  }

  return { samplesPerPeak, peaks };
}

export function generateWaveformPeaks(
  channelData: Float32Array[],
  sampleRate: number,
): WaveformPeaks {
  const safeSampleRate = sampleRate > 0 ? sampleRate : 0;
  const length = channelData.reduce((max, channel) => Math.max(max, channel.length), 0);
  const durationSeconds = safeSampleRate > 0 ? length / safeSampleRate : 0;

  const levels: WaveformPeakLevel[] = [];
  if (length > 0) {
    const finest = generatePeakLevelFromChannels(channelData, PEAK_BUCKET_SIZES[0]!);
    levels.push(...buildPeakPyramidFromFinest(finest));
  }

  return {
    sampleRate: safeSampleRate,
    durationSeconds,
    channelCount: channelData.length,
    levels,
  };
}

export async function generateWaveformPeaksAsync(
  channelData: Float32Array[],
  sampleRate: number,
  options?: GenerateWaveformPeaksOptions,
): Promise<WaveformPeaks> {
  const scheduleYield = options?.scheduleYield ?? defaultScheduleYield;
  const shouldAbort = options?.shouldAbort ?? (() => false);
  const onProgress = options?.onProgress;

  const safeSampleRate = sampleRate > 0 ? sampleRate : 0;
  const length = channelData.reduce((max, channel) => Math.max(max, channel.length), 0);
  const durationSeconds = safeSampleRate > 0 ? length / safeSampleRate : 0;

  const levels: WaveformPeakLevel[] = [];
  const totalLevels = length > 0 ? PEAK_BUCKET_SIZES.length : 0;

  if (length > 0) {
    if (shouldAbort()) {
      throw new Error("Peak generation aborted");
    }

    const finest = await generatePeakLevelFromChannelsAsync(
      channelData,
      PEAK_BUCKET_SIZES[0]!,
      {
        ...options,
        scheduleYield,
        shouldAbort,
      },
    );
    onProgress?.(1, totalLevels);
    await scheduleYield();

    const pyramid = await buildPeakPyramidFromFinestAsync(finest, {
      ...options,
      scheduleYield,
      shouldAbort,
      onProgress: (completedCoarseLevels, coarseTotal) => {
        onProgress?.(completedCoarseLevels, coarseTotal);
      },
    });
    levels.push(...pyramid);
  }

  return {
    sampleRate: safeSampleRate,
    durationSeconds,
    channelCount: channelData.length,
    levels,
  };
}

export function selectPeakLevel(
  peaks: WaveformPeaks,
  pixelsWide: number,
  sourceStartSeconds: number,
  sourceEndSeconds: number,
): WaveformPeakLevel {
  if (peaks.levels.length === 0) {
    return { samplesPerPeak: PEAK_BUCKET_SIZES[0], peaks: new Float32Array(0) };
  }

  const visibleDuration = Math.max(0, sourceEndSeconds - sourceStartSeconds);
  const visibleSamples = visibleDuration * peaks.sampleRate;
  const desiredSamplesPerPeak = visibleSamples / Math.max(1, pixelsWide);

  let selected = peaks.levels[0]!;
  for (const level of peaks.levels) {
    if (level.samplesPerPeak <= desiredSamplesPerPeak) {
      selected = level;
    } else {
      break;
    }
  }

  return selected;
}

export function slicePeaksForWindow(
  { sampleRate, durationSeconds, fileSecondsAt }: WaveformPeaks,
  { peaks, samplesPerPeak }: WaveformPeakLevel,
  sourceStartSeconds: number,
  sourceEndSeconds: number,
): Float32Array {
  if (peaks.length === 0 || samplesPerPeak <= 0 || sampleRate <= 0) {
    return new Float32Array(0);
  }

  const peakCount = Math.ceil(Math.round(durationSeconds * sampleRate) / samplesPerPeak);
  const startSample = Math.max(0, sourceStartSeconds * sampleRate);
  const endSample = Math.max(startSample, sourceEndSeconds * sampleRate);
  const startPeak = Math.min(Math.floor(startSample / samplesPerPeak), peakCount);
  const endPeak = Math.min(Math.ceil(endSample / samplesPerPeak), peakCount);
  if (!fileSecondsAt) return peaks.slice(startPeak * 2, endPeak * 2);

  const secondsPerPeak = samplesPerPeak / sampleRate;
  const slice = new Float32Array((endPeak - startPeak) * 2);
  for (let index = 0; index < slice.length; index += 2) {
    const seconds = fileSecondsAt((startPeak + index / 2 + 0.5) * secondsPerPeak);
    const filePeak = Math.max(0, Math.floor(seconds / secondsPerPeak)) * 2;
    slice[index] = peaks[filePeak] ?? 0;
    slice[index + 1] = peaks[filePeak + 1] ?? 0;
  }
  return slice;
}

export function getPeaksForDisplay(
  peaks: WaveformPeaks,
  pixelsWide: number,
  sourceStartSeconds: number,
  sourceEndSeconds: number,
): Float32Array {
  const level = selectPeakLevel(peaks, pixelsWide, sourceStartSeconds, sourceEndSeconds);
  return slicePeaksForWindow(peaks, level, sourceStartSeconds, sourceEndSeconds);
}

/**
 * Peaks of the same audio played backwards from `fromSeconds`, for drawing. Exact
 * to one bucket, and flat where the audio had already ended.
 */
export function reverseWaveformPeaks(
  peaks: WaveformPeaks,
  fromSeconds: number,
): WaveformPeaks {
  const { fileSecondsAt = (seconds) => seconds } = peaks;
  return {
    ...peaks,
    durationSeconds: fromSeconds,
    fileSecondsAt: (seconds) => fileSecondsAt(fromSeconds - seconds),
  };
}

/** The waveform of a file whose hits have moved, at the same length. */
export function retimeWaveformPeaks(
  peaks: WaveformPeaks,
  timing: ClipTiming,
): WaveformPeaks {
  return { ...peaks, fileSecondsAt: (seconds) => recordedAt(seconds, timing) };
}
