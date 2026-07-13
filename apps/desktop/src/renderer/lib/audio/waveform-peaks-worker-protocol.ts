import type { WaveformPeakLevel, WaveformPeaks } from "./waveform-peaks";

export type WaveformPeaksWorkerRequest = {
  id: number;
  channelBuffers: ArrayBuffer[];
  channelLengths: number[];
  sampleRate: number;
};

export type WaveformPeaksWorkerLevelPayload = {
  samplesPerPeak: number;
  peaksBuffer: ArrayBuffer;
};

export type WaveformPeaksWorkerSuccess = {
  id: number;
  ok: true;
  sampleRate: number;
  durationSeconds: number;
  channelCount: number;
  levels: WaveformPeaksWorkerLevelPayload[];
};

export type WaveformPeaksWorkerFailure = {
  id: number;
  ok: false;
  error: string;
};

export type WaveformPeaksWorkerResponse = WaveformPeaksWorkerSuccess | WaveformPeaksWorkerFailure;

export function serializePeaksForWorker(peaks: WaveformPeaks): WaveformPeaksWorkerLevelPayload[] {
  return peaks.levels.map((level) => ({
    samplesPerPeak: level.samplesPerPeak,
    peaksBuffer: level.peaks.buffer as ArrayBuffer,
  }));
}

export function deserializePeaksFromWorker(payload: WaveformPeaksWorkerSuccess): WaveformPeaks {
  const levels: WaveformPeakLevel[] = payload.levels.map((level) => ({
    samplesPerPeak: level.samplesPerPeak,
    peaks: new Float32Array(level.peaksBuffer),
  }));

  return {
    sampleRate: payload.sampleRate,
    durationSeconds: payload.durationSeconds,
    channelCount: payload.channelCount,
    levels,
  };
}
