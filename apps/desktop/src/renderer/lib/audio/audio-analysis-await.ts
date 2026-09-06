import type {
  AudioAnalysisCache,
  AudioAnalysisCacheStatus,
  AudioAnalysisRequestKey,
} from "./audio-analysis-cache";
import { requestKeysMatch } from "./audio-analysis-cache";

export const AGENT_ANALYSIS_TIMEOUT_MS = 120_000;
/** Post-generation UI beat detection should fail fast without blocking preview. */
export const GENERATED_AUDIO_BEAT_DETECTION_TIMEOUT_MS = 5_000;

export type AudioAnalysisWaitCache = Pick<
  AudioAnalysisCache,
  "subscribe" | "getStatus" | "cancel" | "retry" | "request"
>;

export type WaitForAudioAnalysisOptions = {
  /** When true, aborts the shared cache request on timeout or generation change. */
  cancelSharedRequestOnAbort?: boolean;
  pollIntervalMs?: number;
};

/**
 * Waits for cache status for an exact request key.
 * Subscribes before starting the request and rechecks immediately after.
 */
export async function waitForAudioAnalysisStatus(
  cache: AudioAnalysisWaitCache,
  requestKey: AudioAnalysisRequestKey,
  startRequest: () => void,
  generationAtStart: number,
  getGeneration: () => number,
  timeoutMs: number,
  options: WaitForAudioAnalysisOptions = {},
): Promise<AudioAnalysisCacheStatus> {
  const cancelSharedRequestOnAbort = options.cancelSharedRequestOnAbort ?? false;
  const pollIntervalMs = options.pollIntervalMs ?? 100;

  return new Promise((resolve) => {
    let settled = false;

    function finish(status: AudioAnalysisCacheStatus) {
      if (settled) return;
      settled = true;
      unsubscribe();
      clearTimeout(timeoutHandle);
      clearInterval(pollHandle);
      resolve(status);
    }

    function abortWait(reason: string) {
      if (cancelSharedRequestOnAbort) {
        cache.cancel(requestKey);
      }
      finish({ state: "error", error: reason, canRetry: true });
    }

    const timeoutHandle = setTimeout(() => {
      abortWait("Analysis timed out.");
    }, timeoutMs);

    const pollHandle = setInterval(() => {
      if (getGeneration() !== generationAtStart) {
        abortWait("Analysis cancelled.");
        return;
      }
      const polled = cache.getStatus(requestKey);
      if (polled.state === "ready" || polled.state === "error") {
        finish(polled);
      }
    }, pollIntervalMs);

    const unsubscribe = cache.subscribe((eventKey, status) => {
      if (!requestKeysMatch(eventKey, requestKey)) return;
      if (status.state === "ready" || status.state === "error") {
        finish(status);
      }
    });

    const beforeRequest = cache.getStatus(requestKey);
    if (beforeRequest.state === "ready") {
      finish(beforeRequest);
      return;
    }

    startRequest();

    const afterRequest = cache.getStatus(requestKey);
    if (afterRequest.state === "ready") {
      finish(afterRequest);
    }
  });
}

/** Agent analyzeAudio tool: cancels shared cache work on timeout/generation change. */
export function waitForAnalysisWithRequest(
  cache: AudioAnalysisWaitCache,
  requestKey: AudioAnalysisRequestKey,
  startRequest: () => void,
  generationAtStart: number,
  getGeneration: () => number,
  timeoutMs = AGENT_ANALYSIS_TIMEOUT_MS,
): Promise<AudioAnalysisCacheStatus> {
  return waitForAudioAnalysisStatus(
    cache,
    requestKey,
    startRequest,
    generationAtStart,
    getGeneration,
    timeoutMs,
    { cancelSharedRequestOnAbort: true },
  );
}
