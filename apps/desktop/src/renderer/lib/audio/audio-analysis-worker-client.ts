import type { AudioAnalysisResult } from "@composer/listen/audio-analysis-schema";
import { runAudioDspAnalysis } from "@composer/listen/audio-dsp";
import {
  serializeAnalysisRequest,
  validateWorkerResponseAgainstRequest,
  type AudioAnalysisWorkerRequest,
  type AudioAnalysisWorkerResponse,
} from "./audio-analysis-worker-protocol";

export type AnalyzeAudioDspOptions = {
  sourceRange: AudioAnalysisWorkerRequest["sourceRange"];
  analyzedCoverage: AudioAnalysisResult["analyzedCoverage"];
  channelCount: number;
  landmarkOffsetSeconds?: number;
  signal?: AbortSignal;
  shouldAbort?: () => boolean;
  scheduleYield?: () => Promise<void>;
};

function combineAbortChecks(
  signal?: AbortSignal,
  shouldAbort?: () => boolean,
): () => boolean {
  return () => Boolean(signal?.aborted || shouldAbort?.());
}

async function runMainThreadFallback(
  channelData: Float32Array[],
  sampleRate: number,
  options: AnalyzeAudioDspOptions,
): Promise<AudioAnalysisResult> {
  return runAudioDspAnalysis(channelData, sampleRate, {
    sourceRange: options.sourceRange,
    analyzedCoverage: options.analyzedCoverage,
    channelCount: options.channelCount,
    sourceSampleRate: sampleRate,
    landmarkOffsetSeconds: options.landmarkOffsetSeconds,
    shouldAbort: combineAbortChecks(options.signal, options.shouldAbort),
    scheduleYield: options.scheduleYield,
  });
}

export async function analyzeAudioWithWorker(
  channelData: Float32Array[],
  sampleRate: number,
  options: AnalyzeAudioDspOptions,
): Promise<AudioAnalysisResult> {
  const shouldAbort = combineAbortChecks(options.signal, options.shouldAbort);
  if (shouldAbort()) {
    throw new Error("Audio analysis aborted");
  }

  if (typeof Worker === "undefined") {
    return runMainThreadFallback(channelData, sampleRate, options);
  }

  let worker: Worker | null = null;
  try {
    worker = new Worker(new URL("./audio-analysis.worker.ts", import.meta.url), {
      type: "module",
    });
  } catch {
    return runMainThreadFallback(channelData, sampleRate, options);
  }

  const requestId = Math.floor(Math.random() * 2_147_483_647);
  const { request, transferables } = serializeAnalysisRequest(
    requestId,
    channelData,
    sampleRate,
    options.sourceRange,
    options.analyzedCoverage,
    options.channelCount,
    options.landmarkOffsetSeconds,
  );

  return new Promise<AudioAnalysisResult>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      fn();
    };

    const onAbort = () => {
      finish(() => reject(new Error("Audio analysis aborted")));
    };

    const cleanup = () => {
      options.signal?.removeEventListener("abort", onAbort);
      worker?.terminate();
      worker = null;
    };

    options.signal?.addEventListener("abort", onAbort, { once: true });

    worker!.onmessage = (event: MessageEvent<AudioAnalysisWorkerResponse>) => {
      const response = event.data;
      if (response.id !== requestId) {
        return;
      }
      if (shouldAbort()) {
        finish(() => reject(new Error("Audio analysis aborted")));
        return;
      }
      try {
        const result = validateWorkerResponseAgainstRequest(response, request);
        finish(() => resolve(result));
      } catch (error) {
        finish(() => reject(error instanceof Error ? error : new Error(String(error))));
      }
    };

    worker!.onerror = () => {
      worker?.terminate();
      worker = null;
      if (shouldAbort()) {
        finish(() => reject(new Error("Audio analysis aborted")));
        return;
      }
      void runMainThreadFallback(channelData, sampleRate, options)
        .then((fallback) => {
          finish(() => resolve(fallback));
        })
        .catch((fallbackError) => {
          finish(() =>
            reject(
              fallbackError instanceof Error
                ? fallbackError
                : new Error(String(fallbackError)),
            ),
          );
        });
    };

    if (shouldAbort()) {
      finish(() => reject(new Error("Audio analysis aborted")));
      return;
    }

    worker!.postMessage(request, transferables);
  });
}

export function isAudioAnalysisWorkerAvailable(): boolean {
  return typeof Worker !== "undefined";
}

/** @internal Test hook retained for compatibility. */
export function resetAudioAnalysisWorkerClientForTests(): void {
  // Per-request workers; nothing global to reset.
}
