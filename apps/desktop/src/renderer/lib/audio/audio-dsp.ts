import {
  AUDIO_ANALYSIS_ALGORITHM_VERSION,
  MAX_ANALYSIS_SAMPLE_RATE,
  MAX_SECTION_BOUNDARIES,
  MAX_TRANSIENT_REPORT_COUNT,
  MAX_WAVEFORM_LANDMARKS,
  type AnalyzedCoverage,
  type AudioAnalysisResult,
  type ScalarAnalysisField,
} from "@composer/desktop/shared/audio-analysis-schema";
import { mergeChannelsToMono } from "./waveform-peaks";

export const SILENCE_LINEAR_THRESHOLD = 0.003;
export const ANALYSIS_FRAME_SIZE = 2048;
export const ANALYSIS_HOP_SIZE = 512;
export const MIN_BPM = 60;
export const MAX_BPM = 200;
export const MIN_CHROMA_ENERGY = 0.02;
export const MIN_CHROMA_PEAKINESS = 2.2;
export const MIN_KEY_MARGIN = 0.05;
export const DSP_YIELD_EVERY_FRAMES = 32;

const PITCH_CLASS_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;
const A4_HZ = 440;

const KRUMHANSL_MAJOR = [
  6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88,
];
const KRUMHANSL_MINOR = [
  6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17,
];

export type RunAudioDspOptions = {
  sourceRange: { startSeconds: number; endSeconds: number; durationSeconds: number };
  analyzedCoverage: AnalyzedCoverage;
  channelCount: number;
  sourceSampleRate: number;
  landmarkOffsetSeconds?: number;
  shouldAbort?: () => boolean;
  scheduleYield?: () => Promise<void>;
};

function measured(value: number, unit: string): ScalarAnalysisField {
  return { kind: "measured", value, unit };
}

function estimated(
  value: number,
  unit: string,
  confidence: number,
  method: string,
): ScalarAnalysisField {
  return {
    kind: "estimated",
    value,
    unit,
    confidence: Math.min(1, Math.max(0, confidence)),
    method,
  };
}

function unknown(reason: string): ScalarAnalysisField {
  return { kind: "unknown", reason };
}

function assertNotAborted(shouldAbort?: () => boolean): void {
  if (shouldAbort?.()) {
    throw new Error("Audio analysis aborted");
  }
}

async function processFramesWithYield(
  frameCount: number,
  options: Pick<RunAudioDspOptions, "shouldAbort" | "scheduleYield"> | undefined,
  processFrame: (frame: number) => void,
  frameStep = 1,
  startFrame = 0,
): Promise<void> {
  if (startFrame >= frameCount) return;
  assertNotAborted(options?.shouldAbort);
  if (
    startFrame > 0 &&
    startFrame % DSP_YIELD_EVERY_FRAMES === 0 &&
    options?.scheduleYield
  ) {
    await options.scheduleYield();
  }
  processFrame(startFrame);
  return processFramesWithYield(
    frameCount,
    options,
    processFrame,
    frameStep,
    startFrame + frameStep,
  );
}

export function linearToDbfs(sample: number): number {
  const abs = Math.abs(sample);
  if (abs <= 1e-10) return -120;
  return 20 * Math.log10(abs);
}

export function computePeakDbfs(mono: Float32Array): number {
  if (mono.length === 0) return -120;
  let peak = 0;
  for (let i = 0; i < mono.length; i += 1) {
    const abs = Math.abs(mono[i] ?? 0);
    if (abs > peak) peak = abs;
  }
  return linearToDbfs(peak);
}

export function computeRmsDbfs(mono: Float32Array): number {
  if (mono.length === 0) return -120;
  let sumSquares = 0;
  for (let i = 0; i < mono.length; i += 1) {
    const sample = mono[i] ?? 0;
    sumSquares += sample * sample;
  }
  const rms = Math.sqrt(sumSquares / mono.length);
  return linearToDbfs(rms);
}

export function computeSilenceRatio(
  mono: Float32Array,
  threshold = SILENCE_LINEAR_THRESHOLD,
): number {
  if (mono.length === 0) return 1;
  let silent = 0;
  for (let i = 0; i < mono.length; i += 1) {
    if (Math.abs(mono[i] ?? 0) < threshold) silent += 1;
  }
  return silent / mono.length;
}

/** Peak/RMS-aware near-silence gate: sparse clicks stay analyzable. */
export function classifyNearSilence(input: {
  peakDb: number;
  rmsDb: number;
  silenceRatio: number;
}): boolean {
  const { peakDb, rmsDb, silenceRatio } = input;
  if (peakDb <= -80) return true;
  if (peakDb > -45) return false;
  return silenceRatio > 0.98 && rmsDb <= -50;
}

/** Bounded box averaging decimation (anti-aliasing vs nearest-neighbor). */
export function downsampleMono(
  mono: Float32Array,
  sourceSampleRate: number,
  targetSampleRate: number,
): Float32Array {
  if (targetSampleRate >= sourceSampleRate) return mono;
  const ratio = sourceSampleRate / targetSampleRate;
  const outputLength = Math.max(1, Math.floor(mono.length / ratio));
  const output = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(mono.length, Math.floor((i + 1) * ratio));
    if (end <= start) {
      output[i] = mono[Math.min(start, mono.length - 1)] ?? 0;
      continue;
    }
    let sum = 0;
    for (let j = start; j < end; j += 1) {
      sum += mono[j] ?? 0;
    }
    output[i] = sum / (end - start);
  }
  return output;
}

export function applyHannWindow(frame: Float32Array): Float32Array {
  const windowed = new Float32Array(frame.length);
  const denom = Math.max(1, frame.length - 1);
  for (let i = 0; i < frame.length; i += 1) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / denom));
    windowed[i] = (frame[i] ?? 0) * w;
  }
  return windowed;
}

export async function computeFrameEnergiesAsync(
  mono: Float32Array,
  frameSize = ANALYSIS_FRAME_SIZE,
  hopSize = ANALYSIS_HOP_SIZE,
  options?: Pick<RunAudioDspOptions, "shouldAbort" | "scheduleYield">,
): Promise<Float32Array> {
  const frameCount = Math.max(0, Math.floor((mono.length - frameSize) / hopSize) + 1);
  const energies = new Float32Array(frameCount);
  await processFramesWithYield(frameCount, options, (frame) => {
    const start = frame * hopSize;
    let sum = 0;
    for (let i = 0; i < frameSize; i += 1) {
      const sample = mono[start + i] ?? 0;
      sum += sample * sample;
    }
    energies[frame] = sum / frameSize;
  });
  return energies;
}

export function computeFrameEnergies(
  mono: Float32Array,
  frameSize = ANALYSIS_FRAME_SIZE,
  hopSize = ANALYSIS_HOP_SIZE,
): Float32Array {
  const frameCount = Math.max(0, Math.floor((mono.length - frameSize) / hopSize) + 1);
  const energies = new Float32Array(frameCount);
  for (let frame = 0; frame < frameCount; frame += 1) {
    const start = frame * hopSize;
    let sum = 0;
    for (let i = 0; i < frameSize; i += 1) {
      const sample = mono[start + i] ?? 0;
      sum += sample * sample;
    }
    energies[frame] = sum / frameSize;
  }
  return energies;
}

export function detectOnsetFrames(energies: Float32Array, thresholdRatio = 1.4): number[] {
  if (energies.length < 3) return [];
  const onsets: number[] = [];
  let mean = 0;
  for (let i = 0; i < energies.length; i += 1) {
    mean += energies[i] ?? 0;
  }
  mean /= energies.length;
  const threshold = mean * thresholdRatio;

  for (let i = 1; i < energies.length; i += 1) {
    const prev = energies[i - 1] ?? 0;
    const current = energies[i] ?? 0;
    if (current > threshold && current > prev * 1.1) {
      onsets.push(i);
    }
  }
  return onsets;
}

function nextPowerOfTwo(value: number): number {
  let power = 1;
  while (power < value) power <<= 1;
  return power;
}

export function fftRadix2(real: Float32Array, imag: Float32Array): void {
  const n = real.length;
  if (n <= 1) return;

  let j = 0;
  for (let i = 1; i < n; i += 1) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tempReal = real[i]!;
      real[i] = real[j]!;
      real[j] = tempReal;
      const tempImag = imag[i]!;
      imag[i] = imag[j]!;
      imag[j] = tempImag;
    }
  }

  for (let size = 2; size <= n; size <<= 1) {
    const halfSize = size >> 1;
    const angle = (-2 * Math.PI) / size;
    const wStepReal = Math.cos(angle);
    const wStepImag = Math.sin(angle);
    for (let i = 0; i < n; i += size) {
      let wReal = 1;
      let wImag = 0;
      for (let k = 0; k < halfSize; k += 1) {
        const evenIndex = i + k;
        const oddIndex = i + k + halfSize;
        const oddReal = real[oddIndex]!;
        const oddImag = imag[oddIndex]!;
        const tReal = wReal * oddReal - wImag * oddImag;
        const tImag = wReal * oddImag + wImag * oddReal;
        real[oddIndex] = real[evenIndex]! - tReal;
        imag[oddIndex] = imag[evenIndex]! - tImag;
        real[evenIndex] = real[evenIndex]! + tReal;
        imag[evenIndex] = imag[evenIndex]! + tImag;
        const nextWReal = wReal * wStepReal - wImag * wStepImag;
        wImag = wReal * wStepImag + wImag * wStepReal;
        wReal = nextWReal;
      }
    }
  }
}

export function computeMagnitudeSpectrum(frame: Float32Array, applyWindow = true): Float32Array {
  const input = applyWindow ? applyHannWindow(frame) : frame;
  const fftSize = nextPowerOfTwo(input.length);
  const real = new Float32Array(fftSize);
  const imag = new Float32Array(fftSize);
  for (let i = 0; i < input.length; i += 1) {
    real[i] = input[i] ?? 0;
  }
  fftRadix2(real, imag);
  const magnitudes = new Float32Array(fftSize / 2);
  for (let i = 0; i < magnitudes.length; i += 1) {
    magnitudes[i] = Math.hypot(real[i] ?? 0, imag[i] ?? 0);
  }
  return magnitudes;
}

export function computeSpectralCentroidHz(
  magnitudes: Float32Array,
  sampleRate: number,
): number {
  let weighted = 0;
  let total = 0;
  for (let i = 1; i < magnitudes.length; i += 1) {
    const magnitude = magnitudes[i] ?? 0;
    const frequency = (i * sampleRate) / (2 * magnitudes.length);
    weighted += frequency * magnitude;
    total += magnitude;
  }
  if (total <= 1e-12) return 0;
  return weighted / total;
}

export async function computeAverageSpectralCentroidHz(
  mono: Float32Array,
  sampleRate: number,
  options?: Pick<RunAudioDspOptions, "shouldAbort" | "scheduleYield">,
): Promise<number> {
  const frameSize = ANALYSIS_FRAME_SIZE;
  const hopSize = ANALYSIS_HOP_SIZE;
  const frameCount = Math.max(0, Math.floor((mono.length - frameSize) / hopSize) + 1);
  if (frameCount === 0) return 0;

  let weightedSum = 0;
  let count = 0;
  const step = Math.max(1, Math.floor(frameCount / 16));

  await processFramesWithYield(
    frameCount,
    options,
    (frame) => {
      const start = frame * hopSize;
      const window = mono.subarray(start, start + frameSize);
      const magnitudes = computeMagnitudeSpectrum(window);
      const centroid = computeSpectralCentroidHz(magnitudes, sampleRate);
      if (centroid > 0) {
        weightedSum += centroid;
        count += 1;
      }
    },
    step,
  );
  return count > 0 ? weightedSum / count : 0;
}

export async function computeChromaVectorAsync(
  mono: Float32Array,
  sampleRate: number,
  options?: Pick<RunAudioDspOptions, "shouldAbort" | "scheduleYield">,
): Promise<Float32Array> {
  const chroma = new Float32Array(12);
  const frameSize = ANALYSIS_FRAME_SIZE;
  const hopSize = ANALYSIS_HOP_SIZE;
  const frameCount = Math.max(0, Math.floor((mono.length - frameSize) / hopSize) + 1);

  await processFramesWithYield(frameCount, options, (frame) => {
    const start = frame * hopSize;
    const window = mono.subarray(start, start + frameSize);
    const magnitudes = computeMagnitudeSpectrum(window);
    for (let bin = 1; bin < magnitudes.length; bin += 1) {
      const frequency = (bin * sampleRate) / (2 * magnitudes.length);
      if (frequency < 50 || frequency > 5000) continue;
      const semitonesFromA4 = Math.round(12 * Math.log2(frequency / A4_HZ));
      // Pitch-class index 0 is C; A4 is 9 semitones above C.
      const pitchClass = ((semitonesFromA4 + 9) % 12 + 12) % 12;
      chroma[pitchClass] += magnitudes[bin] ?? 0;
    }
  });

  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += chroma[i] ?? 0;
  if (sum > 0) {
    for (let i = 0; i < 12; i += 1) chroma[i] /= sum;
  }
  return chroma;
}

export function chromaEnergy(chroma: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += chroma[i] ?? 0;
  return sum;
}

function chromaPeakiness(chroma: Float32Array): number {
  let max = 0;
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const value = chroma[i] ?? 0;
    if (value > max) max = value;
    sum += value;
  }
  if (sum <= 0) return 0;
  const mean = sum / 12;
  return mean > 0 ? max / mean : 0;
}

export function estimateKeyFromChroma(chroma: Float32Array): {
  pitchClass: string;
  scale: "major" | "minor";
  confidence: number;
} | null {
  const energy = chromaEnergy(chroma);
  if (energy < MIN_CHROMA_ENERGY) return null;
  if (chromaPeakiness(chroma) < MIN_CHROMA_PEAKINESS) return null;

  let bestShift = 0;
  let bestScale: "major" | "minor" = "major";
  let bestScore = -Infinity;
  let secondBest = -Infinity;

  for (let shift = 0; shift < 12; shift += 1) {
    let majorScore = 0;
    let minorScore = 0;
    for (let i = 0; i < 12; i += 1) {
      const value = chroma[i] ?? 0;
      majorScore += value * KRUMHANSL_MAJOR[(i - shift + 12) % 12]!;
      minorScore += value * KRUMHANSL_MINOR[(i - shift + 12) % 12]!;
    }

    if (majorScore > bestScore) {
      secondBest = bestScore;
      bestScore = majorScore;
      bestShift = shift;
      bestScale = "major";
    } else if (majorScore > secondBest) {
      secondBest = majorScore;
    }

    if (minorScore > bestScore) {
      secondBest = bestScore;
      bestScore = minorScore;
      bestShift = shift;
      bestScale = "minor";
    } else if (minorScore > secondBest) {
      secondBest = minorScore;
    }
  }

  if (!Number.isFinite(bestScore) || bestScore <= 0) return null;

  let competingSecondBest = -Infinity;
  for (let shift = 0; shift < 12; shift += 1) {
    let majorScore = 0;
    let minorScore = 0;
    for (let i = 0; i < 12; i += 1) {
      const value = chroma[i] ?? 0;
      majorScore += value * KRUMHANSL_MAJOR[(i - shift + 12) % 12]!;
      minorScore += value * KRUMHANSL_MINOR[(i - shift + 12) % 12]!;
    }
    for (const score of [majorScore, minorScore]) {
      if (shift === bestShift) continue;
      if (score > competingSecondBest) competingSecondBest = score;
    }
  }

  const margin =
    competingSecondBest === -Infinity
      ? 1
      : bestScore > 0
        ? (bestScore - competingSecondBest) / bestScore
        : 0;
  if (margin < MIN_KEY_MARGIN) return null;
  const confidence = Math.min(0.95, margin * 2);
  return {
    pitchClass: PITCH_CLASS_NAMES[bestShift]!,
    scale: bestScale,
    confidence,
  };
}

function normalizeBpmToRange(bpm: number): number {
  let normalized = bpm;
  while (normalized < MIN_BPM) normalized *= 2;
  while (normalized > MAX_BPM) normalized /= 2;
  return normalized;
}

function bpmOctaveDistance(bpm: number, target: number): number {
  let best = Math.abs(bpm - target);
  let doubled = bpm;
  for (let i = 0; i < 3; i += 1) {
    doubled *= 2;
    best = Math.min(best, Math.abs(doubled - target));
    best = Math.min(best, Math.abs(doubled / 2 - target));
  }
  return best;
}

function dedupeOnsetFrames(onsets: number[], minGapFrames = 4): number[] {
  if (onsets.length <= 1) return onsets;
  const deduped: number[] = [onsets[0]!];
  for (let i = 1; i < onsets.length; i += 1) {
    const frame = onsets[i]!;
    if (frame - deduped[deduped.length - 1]! >= minGapFrames) {
      deduped.push(frame);
    }
  }
  return deduped;
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1]! + sorted[mid]!) / 2;
  }
  return sorted[mid]!;
}

function smoothHistogramTriangular(histogram: Float32Array): Float32Array {
  const smoothed = new Float32Array(histogram.length);
  for (let i = 0; i < histogram.length; i += 1) {
    const left = i > 0 ? histogram[i - 1]! : 0;
    const center = histogram[i] ?? 0;
    const right = i < histogram.length - 1 ? histogram[i + 1]! : 0;
    smoothed[i] = 0.25 * left + 0.5 * center + 0.25 * right;
  }
  return smoothed;
}

function intervalConsistencyScore(frameLags: number[]): number {
  if (frameLags.length === 0) return 0;
  const medianLag = medianOf(frameLags);
  const deviations = frameLags.map((lag) => Math.abs(lag - medianLag));
  const mad = medianOf(deviations);
  const tolerance = Math.max(1, mad * 2.5, medianLag * 0.12);
  let consistent = 0;
  for (const lag of frameLags) {
    if (Math.abs(lag - medianLag) <= tolerance) consistent += 1;
  }
  return consistent / frameLags.length;
}

/** Onset-interval histogram with octave normalization and frame-quantization robustness. */
export function estimateBpmFromOnsets(
  onsets: number[],
  hopSize: number,
  sampleRate: number,
): { bpm: number; confidence: number } | null {
  const dedupedOnsets = dedupeOnsetFrames(onsets);
  if (dedupedOnsets.length < 4) return null;

  const frameLags: number[] = [];
  const intervals: number[] = [];
  for (let i = 1; i < dedupedOnsets.length; i += 1) {
    const frameLag = dedupedOnsets[i]! - dedupedOnsets[i - 1]!;
    if (frameLag <= 0) continue;
    frameLags.push(frameLag);
    intervals.push((frameLag * hopSize) / sampleRate);
  }
  if (intervals.length === 0) return null;

  const minLag = Math.floor((60 / MAX_BPM) * sampleRate / hopSize);
  const maxLag = Math.ceil((60 / MIN_BPM) * sampleRate / hopSize);
  const histogram = new Float32Array(maxLag - minLag + 1);

  for (const interval of intervals) {
    const lag = Math.round((interval * sampleRate) / hopSize);
    const index = lag - minLag;
    if (index >= 0 && index < histogram.length) {
      histogram[index] += 1;
    }
    const halfLag = Math.round(((interval * 2) * sampleRate) / hopSize);
    const halfIndex = halfLag - minLag;
    if (halfIndex >= 0 && halfIndex < histogram.length) {
      histogram[halfIndex] += 0.5;
    }
  }

  const smoothed = smoothHistogramTriangular(histogram);
  let bestIndex = 0;
  let bestSmoothed = 0;
  let secondSmoothed = 0;
  for (let i = 0; i < smoothed.length; i += 1) {
    const count = smoothed[i] ?? 0;
    if (count > bestSmoothed) {
      secondSmoothed = bestSmoothed;
      bestSmoothed = count;
      bestIndex = i;
    } else if (count > secondSmoothed) {
      secondSmoothed = count;
    }
  }

  if (bestSmoothed <= 0) return null;

  const histogramLag = bestIndex + minLag;
  const medianLag = medianOf(frameLags);
  const consistency = intervalConsistencyScore(frameLags);
  const estimateLag = consistency >= 0.6 ? medianLag : histogramLag;
  if (estimateLag <= 0) return null;

  let bpm = (60 * sampleRate) / (estimateLag * hopSize);
  bpm = normalizeBpmToRange(bpm);
  if (bpm < MIN_BPM || bpm > MAX_BPM) return null;

  const histogramMargin =
    bestSmoothed > 0 ? Math.max(0, (bestSmoothed - secondSmoothed) / bestSmoothed) : 0;
  const confidence = Math.min(
    0.95,
    Math.max(0, histogramMargin * 0.75 + consistency * 0.92),
  );
  if (confidence < 0.08) return null;

  return { bpm: Math.round(bpm * 10) / 10, confidence };
}

export function bpmMatchesWithinOctave(actual: number, expected: number, tolerance = 3): boolean {
  return bpmOctaveDistance(actual, expected) <= tolerance;
}

export function computeNoveltyCurve(energies: Float32Array, kernelSize = 8): Float32Array {
  const novelty = new Float32Array(energies.length);
  for (let i = kernelSize; i < energies.length; i += 1) {
    let diff = 0;
    for (let k = 0; k < kernelSize; k += 1) {
      const current = energies[i - k] ?? 0;
      const previous = energies[i - k - kernelSize] ?? 0;
      const delta = current - previous;
      if (delta > 0) diff += delta;
    }
    novelty[i] = diff;
  }
  return novelty;
}

function brightnessDescriptor(
  centroidHz: number,
): { descriptor: "dark" | "balanced" | "bright"; confidence: number } {
  if (centroidHz < 1200) {
    return { descriptor: "dark", confidence: Math.min(0.9, (1200 - centroidHz) / 1200) };
  }
  if (centroidHz > 2800) {
    return { descriptor: "bright", confidence: Math.min(0.9, (centroidHz - 2800) / 2800) };
  }
  const distance = Math.min(centroidHz - 1200, 2800 - centroidHz);
  return { descriptor: "balanced", confidence: Math.min(0.85, distance / 800 + 0.2) };
}

function estimateVocalPresenceFromSpectrum(
  mono: Float32Array,
  sampleRate: number,
): { present: boolean; confidence: number } {
  const magnitudes = computeMagnitudeSpectrum(
    mono.subarray(0, Math.min(mono.length, ANALYSIS_FRAME_SIZE)),
  );
  let low = 0;
  let mid = 0;
  let high = 0;
  for (let bin = 1; bin < magnitudes.length; bin += 1) {
    const frequency = (bin * sampleRate) / (2 * magnitudes.length);
    const magnitude = magnitudes[bin] ?? 0;
    if (frequency < 300) low += magnitude;
    else if (frequency <= 3400) mid += magnitude;
    else high += magnitude;
  }
  const total = low + mid + high;
  if (total <= 1e-12) return { present: false, confidence: 0.05 };
  const midRatio = mid / total;
  const present = midRatio > 0.45 && mid > low * 0.8;
  const confidence = Math.min(0.45, Math.abs(midRatio - 0.4) * 0.8);
  return { present, confidence };
}

function frameToAbsoluteSeconds(
  frame: number,
  workingRate: number,
  landmarkOffsetSeconds: number,
): number {
  return landmarkOffsetSeconds + (frame * ANALYSIS_HOP_SIZE) / workingRate;
}

export async function runAudioDspAnalysis(
  channelData: Float32Array[],
  sampleRate: number,
  options: RunAudioDspOptions,
): Promise<AudioAnalysisResult> {
  assertNotAborted(options.shouldAbort);

  const mono = mergeChannelsToMono(channelData);
  const workingRate = Math.min(sampleRate, MAX_ANALYSIS_SAMPLE_RATE);
  const workingMono =
    workingRate < sampleRate ? downsampleMono(mono, sampleRate, workingRate) : mono;

  assertNotAborted(options.shouldAbort);

  const peakDb = computePeakDbfs(workingMono);
  const rmsDb = computeRmsDbfs(workingMono);
  const silenceRatio = computeSilenceRatio(workingMono);
  const isSilent = classifyNearSilence({ peakDb, rmsDb, silenceRatio });

  const energies = await computeFrameEnergiesAsync(workingMono, ANALYSIS_FRAME_SIZE, ANALYSIS_HOP_SIZE, options);
  const onsetFrames = detectOnsetFrames(energies);
  const transientCount = onsetFrames.length;
  const durationSeconds = workingMono.length / workingRate;
  const transientDensity = durationSeconds > 0 ? transientCount / durationSeconds : 0;

  const spectralCentroidHz = await computeAverageSpectralCentroidHz(
    workingMono,
    workingRate,
    options,
  );

  const landmarkOffsetSeconds = options.landmarkOffsetSeconds ?? options.sourceRange.startSeconds;

  let bpmField: ScalarAnalysisField = unknown("Not enough transient evidence.");
  let keyField: AudioAnalysisResult["key"] = {
    kind: "unknown",
    reason: "Not enough harmonic content.",
  };
  let brightnessField: AudioAnalysisResult["brightness"] = {
    kind: "unknown",
    reason: "Spectral content insufficient.",
  };

  if (!isSilent) {
    const bpmEstimate = estimateBpmFromOnsets(onsetFrames, ANALYSIS_HOP_SIZE, workingRate);
    if (bpmEstimate && bpmEstimate.confidence > 0) {
      bpmField = estimated(
        bpmEstimate.bpm,
        "BPM",
        bpmEstimate.confidence,
        "onset-interval-histogram",
      );
    }

    const chroma = await computeChromaVectorAsync(workingMono, workingRate, options);
    const keyEstimate = estimateKeyFromChroma(chroma);
    if (keyEstimate) {
      keyField = {
        kind: "estimated",
        pitchClass: keyEstimate.pitchClass,
        scale: keyEstimate.scale,
        confidence: keyEstimate.confidence,
        method: "chroma-krumhansl",
      };
    }

    if (spectralCentroidHz > 0) {
      const brightness = brightnessDescriptor(spectralCentroidHz);
      brightnessField = {
        kind: "estimated",
        descriptor: brightness.descriptor,
        confidence: brightness.confidence,
        method: "spectral-centroid-bands",
      };
    }
  } else {
    bpmField = unknown("Audio is silent or near-silent.");
    keyField = { kind: "unknown", reason: "Audio is silent or near-silent." };
    brightnessField = { kind: "unknown", reason: "Audio is silent or near-silent." };
  }

  assertNotAborted(options.shouldAbort);

  const novelty = computeNoveltyCurve(energies);
  const landmarks: AudioAnalysisResult["waveformLandmarks"] = [];
  for (const frame of onsetFrames.slice(0, MAX_WAVEFORM_LANDMARKS)) {
    landmarks.push({
      timeSeconds: frameToAbsoluteSeconds(frame, workingRate, landmarkOffsetSeconds),
      kind: "onset",
      strength: Math.min(1, (energies[frame] ?? 0) * 10),
    });
  }

  const sectionBoundaries: AudioAnalysisResult["sectionBoundaries"] = [];
  const noveltyPeaks: number[] = [];
  for (let i = 2; i < novelty.length - 2; i += 1) {
    const current = novelty[i] ?? 0;
    if (
      current > (novelty[i - 1] ?? 0) &&
      current > (novelty[i + 1] ?? 0) &&
      current > 0
    ) {
      noveltyPeaks.push(i);
    }
  }
  noveltyPeaks
    .sort((a, b) => (novelty[b] ?? 0) - (novelty[a] ?? 0))
    .slice(0, MAX_SECTION_BOUNDARIES)
    .sort((a, b) => a - b)
    .forEach((frame) => {
      sectionBoundaries.push({
        timeSeconds: frameToAbsoluteSeconds(frame, workingRate, landmarkOffsetSeconds),
        confidence: Math.min(1, (novelty[frame] ?? 0) / ((novelty[frame] ?? 0) + 1)),
      });
      if (landmarks.length < MAX_WAVEFORM_LANDMARKS) {
        landmarks.push({
          timeSeconds: frameToAbsoluteSeconds(frame, workingRate, landmarkOffsetSeconds),
          kind: "novelty-peak",
          strength: Math.min(1, (novelty[frame] ?? 0) * 5),
        });
      }
    });

  const vocalSpectrum = estimateVocalPresenceFromSpectrum(workingMono, workingRate);

  if (options.scheduleYield) {
    await options.scheduleYield();
  }
  assertNotAborted(options.shouldAbort);

  const loudnessEstimate = estimated(
    rmsDb + 3.5,
    "dB",
    isSilent ? 0.1 : 0.55,
    "rms-offset-approx-loudness",
  );

  return {
    algorithmVersion: AUDIO_ANALYSIS_ALGORITHM_VERSION,
    sourceRange: options.sourceRange,
    analyzedCoverage: options.analyzedCoverage,
    channels: options.channelCount,
    sampleRate,
    analyzedSampleRate: workingRate,
    peakDbfs: measured(peakDb, "dBFS"),
    rmsDbfs: measured(rmsDb, "dBFS"),
    loudnessDb: loudnessEstimate,
    silenceRatio: measured(silenceRatio, "ratio"),
    transientCount: measured(Math.min(transientCount, MAX_TRANSIENT_REPORT_COUNT), "count"),
    transientDensityPerSecond: measured(
      Math.round(transientDensity * 100) / 100,
      "transients/s",
    ),
    bpm: bpmField,
    key: keyField,
    spectralCentroidHz: measured(Math.round(spectralCentroidHz), "Hz"),
    brightness: brightnessField,
    waveformLandmarks: landmarks,
    sectionBoundaries,
    vocalPresence: {
      kind: "estimated",
      present: vocalSpectrum.present,
      confidence: vocalSpectrum.confidence,
      method: "mid-band-spectral-heuristic",
    },
  };
}
