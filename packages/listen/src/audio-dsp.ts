import {
  AUDIO_ANALYSIS_ALGORITHM_VERSION,
  MAX_ANALYSIS_SAMPLE_RATE,
  MAX_SECTION_BOUNDARIES,
  MAX_TRANSIENT_REPORT_COUNT,
  MAX_WAVEFORM_LANDMARKS,
  type AnalyzedCoverage,
  type AudioAnalysisResult,
  type ScalarAnalysisField,
} from "./audio-analysis-schema";
import {
  assertNotAborted,
  computeMagnitudeSpectrum,
  processFramesWithYield,
  type FrameLoopOptions,
} from "./audio-spectrum";
import { detectChords } from "./chord-detection";
import { detectKey } from "./key-detection";
import { measurePulse } from "./pulse";
import { downsampleMono, mergeChannelsToMono } from "./mono";

export const SILENCE_LINEAR_THRESHOLD = 0.003;
export const ANALYSIS_FRAME_SIZE = 2048;
export const ANALYSIS_HOP_SIZE = 512;
/** Noise stays below this. Unevenly spaced hits can pass it, but never with high confidence. */
const MIN_TEMPO_PULSE = 0.1;
const TYPICAL_BPM = 120;

export type RunAudioDspOptions = {
  sourceRange: { startSeconds: number; endSeconds: number; durationSeconds: number };
  analyzedCoverage: AnalyzedCoverage;
  channelCount: number;
  sourceSampleRate: number;
  landmarkOffsetSeconds?: number;
} & FrameLoopOptions;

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

export async function computeFrameEnergiesAsync(
  mono: Float32Array,
  frameSize = ANALYSIS_FRAME_SIZE,
  hopSize = ANALYSIS_HOP_SIZE,
  options?: FrameLoopOptions,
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
  options?: FrameLoopOptions,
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

/** Falls off by octaves from a typical tempo, so a dotted rhythm isn't taken for the beat. */
function tempoLikelihood(bpm: number): number {
  return Math.exp(-(Math.log2(bpm / TYPICAL_BPM) ** 2) / 2);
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

/** How many moments, spread over the audio, the vocal check looks at. */
const VOCAL_CHECK_FRAMES = 32;

function estimateVocalPresenceFromSpectrum(
  mono: Float32Array,
  sampleRate: number,
): { present: boolean; confidence: number } {
  let low = 0;
  let mid = 0;
  let high = 0;
  const step = Math.max(ANALYSIS_FRAME_SIZE, Math.floor(mono.length / VOCAL_CHECK_FRAMES));
  for (let start = 0; start === 0 || start + ANALYSIS_FRAME_SIZE <= mono.length; start += step) {
    const magnitudes = computeMagnitudeSpectrum(
      mono.subarray(start, start + ANALYSIS_FRAME_SIZE),
    );
    for (let bin = 1; bin < magnitudes.length; bin += 1) {
      const frequency = (bin * sampleRate) / (2 * magnitudes.length);
      const magnitude = magnitudes[bin] ?? 0;
      if (frequency < 300) low += magnitude;
      else if (frequency <= 3400) mid += magnitude;
      else high += magnitude;
    }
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

  let bpmField: ScalarAnalysisField = unknown("No clear pulse.");
  let keyField: AudioAnalysisResult["key"] = {
    kind: "unknown",
    reason: "No clear key.",
  };
  let chordsField: AudioAnalysisResult["chords"] = {
    kind: "unknown",
    reason: "No clear chords.",
  };
  let brightnessField: AudioAnalysisResult["brightness"] = {
    kind: "unknown",
    reason: "Spectral content insufficient.",
  };

  if (!isSilent) {
    const pulse = measurePulse(workingMono, workingRate).strongest(tempoLikelihood);
    if (pulse.strength >= MIN_TEMPO_PULSE) {
      bpmField = estimated(
        Math.round(pulse.bpm),
        "BPM",
        // Follows how often generated loops with a known tempo came out right.
        Math.min(0.9, 0.5 + pulse.strength),
        "pulse-autocorrelation",
      );
    }

    const keyEstimate = await detectKey(workingMono, workingRate, options);
    if (keyEstimate) {
      keyField = { kind: "estimated", ...keyEstimate, method: "tuned-chroma-correlation" };
    }

    const chords = await detectChords(workingMono, workingRate, options);
    if (chords) {
      chordsField = {
        kind: "estimated",
        spans: chords.map((chord) => ({
          ...chord,
          startSeconds: landmarkOffsetSeconds + chord.startSeconds,
          endSeconds: landmarkOffsetSeconds + chord.endSeconds,
        })),
        method: "learned-chroma-weights",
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
    chordsField = { kind: "unknown", reason: "Audio is silent or near-silent." };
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
    chords: chordsField,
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
