/// <reference lib="webworker" />

import { runAudioDspAnalysis } from "@composer/listen/audio-dsp";
import {
  deserializeChannelDataFromWorker,
  type AudioAnalysisWorkerRequest,
  type AudioAnalysisWorkerFailure,
  type AudioAnalysisWorkerSuccess,
} from "./audio-analysis-worker-protocol";

self.onmessage = (event: MessageEvent<AudioAnalysisWorkerRequest>) => {
  const {
    id,
    channelBuffers,
    channelLengths,
    sampleRate,
    sourceRange,
    analyzedCoverage,
    channelCount,
    landmarkOffsetSeconds,
  } = event.data;

  try {
    const channelData = deserializeChannelDataFromWorker({
      channelBuffers,
      channelLengths,
    });
    if (channelData.length !== channelCount) {
      throw new Error("Worker channel count mismatch");
    }
    void runAudioDspAnalysis(channelData, sampleRate, {
      sourceRange,
      analyzedCoverage,
      channelCount,
      sourceSampleRate: sampleRate,
      landmarkOffsetSeconds,
    }).then((result) => {
      const response: AudioAnalysisWorkerSuccess = { id, ok: true, result };
      self.postMessage(response);
    }).catch((error) => {
      const response: AudioAnalysisWorkerFailure = {
        id,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
      self.postMessage(response);
    });
  } catch (error) {
    const response: AudioAnalysisWorkerFailure = {
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
    self.postMessage(response);
  }
};
