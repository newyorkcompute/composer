/// <reference lib="webworker" />

import { generateWaveformPeaks } from "./waveform-peaks";
import {
  serializePeaksForWorker,
  type WaveformPeaksWorkerFailure,
  type WaveformPeaksWorkerRequest,
  type WaveformPeaksWorkerSuccess,
} from "./waveform-peaks-worker-protocol";

self.onmessage = (event: MessageEvent<WaveformPeaksWorkerRequest>) => {
  const { id, channelBuffers, channelLengths, sampleRate } = event.data;

  try {
    const channelData = channelBuffers.map(
      (buffer, index) => new Float32Array(buffer, 0, channelLengths[index]!),
    );
    const peaks = generateWaveformPeaks(channelData, sampleRate);
    const response: WaveformPeaksWorkerSuccess = {
      id,
      ok: true,
      sampleRate: peaks.sampleRate,
      durationSeconds: peaks.durationSeconds,
      channelCount: peaks.channelCount,
      levels: serializePeaksForWorker(peaks),
    };

    const transferables = response.levels.map((level) => level.peaksBuffer);
    self.postMessage(response, transferables);
  } catch (error) {
    const response: WaveformPeaksWorkerFailure = {
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
    self.postMessage(response);
  }
};
