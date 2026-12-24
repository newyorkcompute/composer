import {
  AUDIO_ANALYSIS_ALGORITHM_VERSION,
  type AudioAnalysisResult,
} from "@composer/listen/audio-analysis-schema";
import { MAX_IMPORT_FILE_BYTES } from "@composer/desktop/shared/import-limits";
import { assetUrl } from "./asset-url";
import { fingerprintAssetBytes } from "./asset-byte-fingerprint";
import {
  mapAudioAnalysisSourceRange,
  secondsToSampleRange,
  sliceChannelDataForRange,
  type AudioAnalysisClipContext,
  type AudioAnalysisTimelineContext,
  type MappedAudioSourceRange,
} from "./audio-analysis-range";
import { analyzeAudioWithWorker } from "./audio-analysis-worker-client";

/** Longer clips are only analyzed this far. */
export const MAX_ANALYSIS_DURATION_SECONDS = 120;

/** Exact cache identity for a completed analysis result. */
export type AudioAnalysisCacheKey = {
  namespace: string;
  fingerprint: string;
  startSample: number;
  endSample: number;
  algorithmVersion: number;
};

export type AudioAnalysisRequestKey = {
  namespace: string;
  assetPath: string;
  clipId: string;
  mappedRange: MappedAudioSourceRange;
  usedBarRange: import("@composer/song").BarRange | null;
};

export type AudioAnalysisCacheEntry = {
  key: AudioAnalysisCacheKey;
  result: AudioAnalysisResult;
};

export type AudioAnalysisCacheStatus =
  | { state: "idle" }
  | { state: "decoding" }
  | { state: "analyzing" }
  | { state: "ready"; entry: AudioAnalysisCacheEntry }
  | { state: "error"; error: string; canRetry: boolean };

export type AudioAnalysisCacheListener = (
  requestKey: AudioAnalysisRequestKey,
  status: AudioAnalysisCacheStatus,
) => void;

type InternalState =
  | { kind: "idle" }
  | { kind: "decoding" }
  | { kind: "analyzing" }
  | { kind: "ready"; entry: AudioAnalysisCacheEntry }
  | { kind: "error"; error: string };

type PendingContext = {
  requestKey: AudioAnalysisRequestKey;
  clip: AudioAnalysisClipContext;
  timeline: AudioAnalysisTimelineContext;
};

const DEFAULT_NAMESPACE = "default";

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext {
  if (!sharedCtx) sharedCtx = new AudioContext();
  return sharedCtx;
}

function defaultDecodeAudioData(arrayBuffer: ArrayBuffer): Promise<AudioBuffer> {
  return getAudioContext().decodeAudioData(arrayBuffer);
}

function defaultScheduleIdle(cb: () => void): void {
  if (typeof requestIdleCallback !== "undefined") {
    requestIdleCallback(() => cb());
  } else {
    setTimeout(cb, 0);
  }
}

function normalizeNamespace(namespace?: string): string {
  const trimmed = namespace?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : DEFAULT_NAMESPACE;
}

export function buildResultCacheId(key: AudioAnalysisCacheKey): string {
  return [
    key.namespace,
    key.fingerprint,
    String(key.startSample),
    String(key.endSample),
    String(key.algorithmVersion),
  ].join("\0");
}

export function buildPendingRequestId(requestKey: AudioAnalysisRequestKey): string {
  return [
    requestKey.namespace,
    requestKey.assetPath,
    requestKey.clipId,
    String(requestKey.mappedRange.startSeconds),
    String(requestKey.mappedRange.endSeconds),
  ].join("\0");
}

export function requestKeysMatch(
  a: AudioAnalysisRequestKey,
  b: AudioAnalysisRequestKey,
): boolean {
  return buildPendingRequestId(a) === buildPendingRequestId(b);
}

export type CreateAudioAnalysisRequestKeyInput = {
  assetPath: string;
  clip: AudioAnalysisClipContext;
  timeline: AudioAnalysisTimelineContext;
  namespace?: string;
};

export type CreateAudioAnalysisRequestKeyResult =
  | { ok: true; requestKey: AudioAnalysisRequestKey }
  | { ok: false; code: string; message: string };

/**
 * Pure mapping/validation of clip + timeline to an exact source-range request key.
 */
export function createAudioAnalysisRequestKey(
  input: CreateAudioAnalysisRequestKeyInput,
): CreateAudioAnalysisRequestKeyResult {
  const namespace = normalizeNamespace(input.namespace);
  const mapped = mapAudioAnalysisSourceRange(input.clip, input.timeline);
  if (!mapped.ok) {
    return { ok: false, code: mapped.code, message: mapped.message };
  }
  return {
    ok: true,
    requestKey: {
      namespace,
      assetPath: input.assetPath,
      clipId: input.clip.clipId,
      mappedRange: mapped.range,
      usedBarRange: mapped.usedBarRange,
    },
  };
}

function toPublicStatus(state: InternalState | undefined): AudioAnalysisCacheStatus {
  if (!state || state.kind === "idle") return { state: "idle" };
  if (state.kind === "decoding") return { state: "decoding" };
  if (state.kind === "analyzing") return { state: "analyzing" };
  if (state.kind === "ready") return { state: "ready", entry: state.entry };
  return { state: "error", error: state.error, canRetry: true };
}

export function buildAnalyzedCoverage(requestedDurationSeconds: number): {
  coverage: AudioAnalysisResult["analyzedCoverage"];
  analyzeRange: MappedAudioSourceRange;
} {
  if (requestedDurationSeconds <= MAX_ANALYSIS_DURATION_SECONDS) {
    return {
      coverage: {
        requestedDurationSeconds,
        analyzedDurationSeconds: requestedDurationSeconds,
        method: "full",
      },
      analyzeRange: {
        startSeconds: 0,
        endSeconds: requestedDurationSeconds,
        durationSeconds: requestedDurationSeconds,
      },
    };
  }

  return {
    coverage: {
      requestedDurationSeconds,
      analyzedDurationSeconds: MAX_ANALYSIS_DURATION_SECONDS,
      method: "head-window",
      limitation: `Detailed DSP capped at ${MAX_ANALYSIS_DURATION_SECONDS}s; analyzed the start of the range.`,
    },
    analyzeRange: {
      startSeconds: 0,
      endSeconds: MAX_ANALYSIS_DURATION_SECONDS,
      durationSeconds: MAX_ANALYSIS_DURATION_SECONDS,
    },
  };
}

const USER_SAFE_ANALYSIS_ERRORS = new Set([
  "Analysis was cancelled.",
  "Audio analysis failed.",
  "Audio asset could not be loaded.",
  "Audio could not be decoded. The file may be corrupt or unsupported.",
  "Audio clip has no duration.",
  "Clip source window is too short to analyze.",
  "Project tempo is invalid.",
  "Selected audio range contains no samples.",
  "The selected bar range does not overlap the audio clip.",
  "The selected bar range must lie fully inside one audio clip for analysis.",
]);

function isUserSafeAnalysisErrorMessage(message: string): boolean {
  if (USER_SAFE_ANALYSIS_ERRORS.has(message)) return true;
  if (message.includes("per-file import limit") || message.includes("analysis limit")) {
    return true;
  }
  return false;
}

export function sanitizeAnalysisErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (
    message.includes("decode") ||
    message.includes("EncodingError") ||
    message.includes("Unable to decode")
  ) {
    return "Audio could not be decoded. The file may be corrupt or unsupported.";
  }
  if (message.includes("aborted") || message.includes("cancelled")) {
    return "Analysis was cancelled.";
  }
  if (message.includes("Failed to fetch")) {
    return "Audio asset could not be loaded.";
  }
  if (isUserSafeAnalysisErrorMessage(message)) {
    return message;
  }
  return "Audio analysis failed.";
}

export class AudioAnalysisCache {
  private readonly maxEntries: number;
  private readonly fetchImpl: typeof fetch;
  private readonly decodeAudioData: (arrayBuffer: ArrayBuffer) => Promise<AudioBuffer>;
  private readonly scheduleIdle: (cb: () => void) => void;

  private generation = 0;
  private readonly namespaceGeneration = new Map<string, number>();
  private activeNamespace = DEFAULT_NAMESPACE;
  private readonly states = new Map<string, InternalState>();
  private readonly fingerprintByAsset = new Map<string, string>();
  private readonly lruOrder: string[] = [];
  private readonly inFlight = new Set<string>();
  private readonly listeners = new Set<AudioAnalysisCacheListener>();
  private readonly abortControllers = new Map<string, AbortController>();
  private readonly pendingContextById = new Map<string, PendingContext>();
  private readonly requestKeyByPendingId = new Map<string, AudioAnalysisRequestKey>();
  private readonly freshFetchInFlight = new Map<string, Promise<ArrayBuffer>>();

  constructor(options?: {
    maxEntries?: number;
    fetchImpl?: typeof fetch;
    decodeAudioData?: (arrayBuffer: ArrayBuffer) => Promise<AudioBuffer>;
    scheduleIdle?: (cb: () => void) => void;
  }) {
    this.maxEntries = options?.maxEntries ?? 24;
    this.fetchImpl = options?.fetchImpl ?? fetch.bind(globalThis);
    this.decodeAudioData = options?.decodeAudioData ?? defaultDecodeAudioData;
    this.scheduleIdle = options?.scheduleIdle ?? defaultScheduleIdle;
  }

  getNamespace(): string {
    return this.activeNamespace;
  }

  setNamespace(namespace: string, options?: { clear?: boolean }): void {
    const nextNamespace = normalizeNamespace(namespace);
    const shouldClear = options?.clear ?? true;
    this.activeNamespace = nextNamespace;
    if (shouldClear) {
      this.clear();
    }
  }

  getGeneration(): number {
    return this.generation;
  }

  findReadyEntryForRequest(requestKey: AudioAnalysisRequestKey): AudioAnalysisCacheEntry | null {
    const fingerprint = this.fingerprintByAsset.get(
      `${requestKey.namespace}\0${requestKey.assetPath}`,
    );
    if (!fingerprint) return null;

    for (const state of this.states.values()) {
      if (state.kind !== "ready") continue;
      const { entry } = state;
      if (entry.key.namespace !== requestKey.namespace) continue;
      if (entry.key.fingerprint !== fingerprint) continue;
      if (entry.key.algorithmVersion !== AUDIO_ANALYSIS_ALGORITHM_VERSION) continue;
      const resultRange = entry.result.sourceRange;
      const mapped = requestKey.mappedRange;
      if (
        Math.abs(resultRange.startSeconds - mapped.startSeconds) < 0.001 &&
        Math.abs(resultRange.endSeconds - mapped.endSeconds) < 0.001
      ) {
        return entry;
      }
    }
    return null;
  }

  getStatus(requestKey: AudioAnalysisRequestKey): AudioAnalysisCacheStatus {
    const pendingId = buildPendingRequestId(requestKey);
    const pendingState = this.states.get(pendingId);
    if (pendingState) return toPublicStatus(pendingState);

    const ready = this.findReadyEntryForRequest(requestKey);
    if (ready) return { state: "ready", entry: ready };

    return { state: "idle" };
  }

  request(input: CreateAudioAnalysisRequestKeyInput): {
    status: AudioAnalysisCacheStatus;
    requestKey: AudioAnalysisRequestKey | null;
  } {
    const created = createAudioAnalysisRequestKey({
      ...input,
      namespace: input.namespace ?? this.activeNamespace,
    });
    if (!created.ok) {
      return {
        status: { state: "error", error: created.message, canRetry: false },
        requestKey: null,
      };
    }

    const { requestKey } = created;
    const pendingId = buildPendingRequestId(requestKey);
    this.requestKeyByPendingId.set(pendingId, requestKey);
    this.pendingContextById.set(pendingId, {
      requestKey,
      clip: input.clip,
      timeline: input.timeline,
    });

    const existing = this.states.get(pendingId);
    if (existing?.kind === "decoding" || existing?.kind === "analyzing" || this.inFlight.has(pendingId)) {
      return { status: toPublicStatus(existing), requestKey };
    }
    if (existing?.kind === "error") {
      return { status: this.getStatus(requestKey), requestKey };
    }

    this.abortControllers.get(pendingId)?.abort();
    const controller = new AbortController();
    this.abortControllers.set(pendingId, controller);
    this.setDecoding(requestKey);
    void this.load(pendingId, controller.signal);
    return { status: { state: "decoding" }, requestKey };
  }

  retry(requestKey: AudioAnalysisRequestKey): AudioAnalysisCacheStatus {
    const pendingId = buildPendingRequestId(requestKey);
    const context = this.pendingContextById.get(pendingId);
    const existing = this.states.get(pendingId);
    if (existing?.kind !== "error" || !context) {
      return this.getStatus(requestKey);
    }
    this.states.delete(pendingId);
    this.removeFromLru(pendingId);
    this.inFlight.delete(pendingId);
    const { status } = this.request({
      assetPath: context.requestKey.assetPath,
      clip: context.clip,
      timeline: context.timeline,
      namespace: context.requestKey.namespace,
    });
    return status;
  }

  cancel(requestKey: AudioAnalysisRequestKey): void {
    const pendingId = buildPendingRequestId(requestKey);
    this.abortControllers.get(pendingId)?.abort();
    this.abortControllers.delete(pendingId);
    this.inFlight.delete(pendingId);
    this.states.delete(pendingId);
    this.removeFromLru(pendingId);
    this.notify(requestKey);
  }

  subscribe(listener: AudioAnalysisCacheListener): () => void {
    const wrapped = (requestKey: AudioAnalysisRequestKey, status: AudioAnalysisCacheStatus) => {
      try {
        listener(requestKey, status);
      } catch {
        // Isolate listener failures.
      }
    };
    this.listeners.add(wrapped);
    return () => this.listeners.delete(wrapped);
  }

  clear(namespace?: string): void {
    if (namespace === undefined) {
      this.generation += 1;
      this.namespaceGeneration.clear();
      for (const controller of this.abortControllers.values()) {
        controller.abort();
      }
      this.abortControllers.clear();
      const evictedRequestKeys = [...this.requestKeyByPendingId.values()];
      this.states.clear();
      this.fingerprintByAsset.clear();
      this.lruOrder.length = 0;
      this.inFlight.clear();
      this.pendingContextById.clear();
      this.requestKeyByPendingId.clear();
      this.notifyIdle(evictedRequestKeys);
      return;
    }

    const normalized = normalizeNamespace(namespace);
    const prefix = `${normalized}\0`;
    this.bumpNamespaceGeneration(normalized);

    for (const [pendingId, controller] of [...this.abortControllers]) {
      if (!pendingId.startsWith(prefix)) continue;
      controller.abort();
      this.abortControllers.delete(pendingId);
      this.inFlight.delete(pendingId);
    }

    const evictedRequestKeys: AudioAnalysisRequestKey[] = [];

    for (const id of [...this.lruOrder]) {
      if (!id.startsWith(prefix)) continue;
      this.invalidateResult(id);
    }

    for (const pendingId of [...this.states.keys()]) {
      if (!pendingId.startsWith(prefix)) continue;
      const requestKey = this.requestKeyByPendingId.get(pendingId);
      if (requestKey) evictedRequestKeys.push(requestKey);
      this.states.delete(pendingId);
      this.inFlight.delete(pendingId);
    }

    for (const [assetKey] of [...this.fingerprintByAsset]) {
      if (assetKey.startsWith(prefix)) {
        this.fingerprintByAsset.delete(assetKey);
      }
    }

    for (const pendingId of [...this.pendingContextById.keys()]) {
      if (!pendingId.startsWith(prefix)) continue;
      const requestKey = this.requestKeyByPendingId.get(pendingId);
      if (requestKey) evictedRequestKeys.push(requestKey);
      this.pendingContextById.delete(pendingId);
      this.requestKeyByPendingId.delete(pendingId);
    }

    this.notifyIdle(evictedRequestKeys);
  }

  size(namespace?: string): number {
    if (namespace === undefined) return this.lruOrder.length;
    const prefix = `${normalizeNamespace(namespace)}\0`;
    return this.lruOrder.filter((id) => id.startsWith(prefix)).length;
  }

  private async load(pendingId: string, signal: AbortSignal): Promise<void> {
    const context = this.pendingContextById.get(pendingId);
    if (!context || this.inFlight.has(pendingId)) return;

    const { requestKey } = context;
    const loadGeneration = this.generation;
    const loadNamespaceGeneration = this.getNamespaceGeneration(requestKey.namespace);
    this.inFlight.add(pendingId);
    const isStale = () =>
      loadGeneration !== this.generation ||
      loadNamespaceGeneration !== this.getNamespaceGeneration(requestKey.namespace) ||
      signal.aborted;

    try {
      const fingerprintKey = `${requestKey.namespace}\0${requestKey.assetPath}`;
      const previousFingerprint = this.fingerprintByAsset.get(fingerprintKey);

      const freshBytes = await this.fetchFreshAssetBytesForFingerprint(
        requestKey.namespace,
        requestKey.assetPath,
      );
      if (isStale()) return;

      const fingerprint = await fingerprintAssetBytes(freshBytes);
      if (previousFingerprint && previousFingerprint !== fingerprint) {
        this.evictEntriesForAsset(requestKey.namespace, requestKey.assetPath);
      }
      this.fingerprintByAsset.set(fingerprintKey, fingerprint);
      if (isStale()) return;

      const readyEntry = this.findReadyEntryForRequest(requestKey);
      if (readyEntry) {
        const readyResultId = buildResultCacheId(readyEntry.key);
        this.states.set(pendingId, { kind: "ready", entry: readyEntry });
        this.touchLru(readyResultId);
        this.notify(requestKey);
        return;
      }

      const sampleRange = secondsToSampleRange(
        requestKey.mappedRange.startSeconds,
        requestKey.mappedRange.endSeconds,
        1,
      );
      const provisionalResultKey: AudioAnalysisCacheKey = {
        namespace: requestKey.namespace,
        fingerprint,
        startSample: sampleRange.startSample,
        endSample: sampleRange.endSample,
        algorithmVersion: AUDIO_ANALYSIS_ALGORITHM_VERSION,
      };
      const resultId = buildResultCacheId(provisionalResultKey);
      const cachedReady = this.states.get(resultId);
      if (cachedReady?.kind === "ready") {
        this.states.set(pendingId, cachedReady);
        this.touchLru(resultId);
        this.notify(requestKey);
        return;
      }

      const arrayBuffer = freshBytes;
      if (isStale()) return;

      // Full-file decode via AudioContext is a platform limitation; import-size and
      // analyzed-range caps above bound work done per request.
      const audioBuffer = await this.decodeAudioData(arrayBuffer);
      if (isStale()) return;

      const realSampleRange = secondsToSampleRange(
        requestKey.mappedRange.startSeconds,
        requestKey.mappedRange.endSeconds,
        audioBuffer.sampleRate,
      );
      const realResultKey: AudioAnalysisCacheKey = {
        namespace: requestKey.namespace,
        fingerprint,
        startSample: realSampleRange.startSample,
        endSample: realSampleRange.endSample,
        algorithmVersion: AUDIO_ANALYSIS_ALGORITHM_VERSION,
      };
      const realResultId = buildResultCacheId(realResultKey);
      const realCachedReady = this.states.get(realResultId);
      if (realCachedReady?.kind === "ready") {
        this.states.set(pendingId, realCachedReady);
        this.touchLru(realResultId);
        this.notify(requestKey);
        return;
      }

      const channelData: Float32Array[] = [];
      for (let i = 0; i < audioBuffer.numberOfChannels; i += 1) {
        channelData.push(audioBuffer.getChannelData(i));
      }

      const sliced = sliceChannelDataForRange(
        channelData,
        audioBuffer.sampleRate,
        requestKey.mappedRange,
      );
      const { coverage, analyzeRange } = buildAnalyzedCoverage(
        requestKey.mappedRange.durationSeconds,
      );
      const boundedChannelData = sliceChannelDataForRange(
        sliced,
        audioBuffer.sampleRate,
        analyzeRange,
      );

      if (boundedChannelData.every((channel) => channel.length === 0)) {
        throw new Error("Selected audio range contains no samples.");
      }

      this.setAnalyzing(requestKey);

      const landmarkOffsetSeconds =
        requestKey.mappedRange.startSeconds + analyzeRange.startSeconds;

      const result = await analyzeAudioWithWorker(
        boundedChannelData,
        audioBuffer.sampleRate,
        {
          sourceRange: requestKey.mappedRange,
          analyzedCoverage: coverage,
          channelCount: audioBuffer.numberOfChannels,
          landmarkOffsetSeconds,
          signal,
          scheduleYield: () =>
            new Promise<void>((resolve) => {
              this.scheduleIdle(() => resolve());
            }),
          shouldAbort: isStale,
        },
      );

      if (isStale()) return;

      const entry: AudioAnalysisCacheEntry = {
        key: realResultKey,
        result,
      };
      this.setReady(realResultId, pendingId, entry, requestKey);
    } catch (error) {
      if (isStale()) return;
      this.setError(requestKey, sanitizeAnalysisErrorMessage(error));
    } finally {
      this.inFlight.delete(pendingId);
      this.abortControllers.delete(pendingId);
    }
  }

  /**
   * Bounded network read for fingerprint revalidation only. Never mutates the shared
   * playback byte cache or revokes live blob URLs.
   */
  private fetchFreshAssetBytesForFingerprint(
    namespace: string,
    assetPath: string,
  ): Promise<ArrayBuffer> {
    const id = `${normalizeNamespace(namespace)}\0${assetPath}`;
    let pending = this.freshFetchInFlight.get(id);
    if (!pending) {
      pending = this.loadFreshAssetBytes(assetPath).finally(() => {
        if (this.freshFetchInFlight.get(id) === pending) {
          this.freshFetchInFlight.delete(id);
        }
      });
      this.freshFetchInFlight.set(id, pending);
    }
    return pending.then((buffer) => buffer.slice(0));
  }

  private async loadFreshAssetBytes(assetPath: string): Promise<ArrayBuffer> {
    const response = await this.fetchImpl(assetUrl(assetPath));
    if (!response.ok) {
      throw new Error(`Failed to fetch asset: ${response.status}`);
    }

    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > MAX_IMPORT_FILE_BYTES) {
      throw new Error(
        `Audio file exceeds the ${Math.round(MAX_IMPORT_FILE_BYTES / (1024 * 1024))} MB analysis limit.`,
      );
    }

    return buffer.slice(0);
  }

  private evictEntriesForAsset(namespace: string, assetPath: string): void {
    const fingerprintKey = `${namespace}\0${assetPath}`;
    const fingerprint = this.fingerprintByAsset.get(fingerprintKey);
    if (!fingerprint) return;

    for (const id of [...this.lruOrder]) {
      if (!id.startsWith(`${namespace}\0${fingerprint}\0`)) continue;
      this.invalidateResult(id);
    }
    this.fingerprintByAsset.delete(fingerprintKey);
  }

  private setDecoding(requestKey: AudioAnalysisRequestKey): void {
    const pendingId = buildPendingRequestId(requestKey);
    this.states.set(pendingId, { kind: "decoding" });
    this.notify(requestKey);
  }

  private setAnalyzing(requestKey: AudioAnalysisRequestKey): void {
    const pendingId = buildPendingRequestId(requestKey);
    this.states.set(pendingId, { kind: "analyzing" });
    this.notify(requestKey);
  }

  private setReady(
    resultId: string,
    pendingId: string,
    entry: AudioAnalysisCacheEntry,
    requestKey: AudioAnalysisRequestKey,
  ): void {
    this.states.set(resultId, { kind: "ready", entry });
    this.states.set(pendingId, { kind: "ready", entry });
    this.touchLru(resultId);
    this.evictIfNeeded();
    this.notify(requestKey);
  }

  private setError(requestKey: AudioAnalysisRequestKey, error: string): void {
    const pendingId = buildPendingRequestId(requestKey);
    this.states.set(pendingId, { kind: "error", error });
    this.notify(requestKey);
  }

  private touchLru(id: string): void {
    this.removeFromLru(id);
    this.lruOrder.push(id);
  }

  private removeFromLru(id: string): void {
    const index = this.lruOrder.indexOf(id);
    if (index >= 0) this.lruOrder.splice(index, 1);
  }

  private evictIfNeeded(): void {
    while (this.lruOrder.length > this.maxEntries) {
      const evictIndex = this.lruOrder.findIndex((entryId) => !this.inFlight.has(entryId));
      if (evictIndex < 0) break;
      const evicted = this.lruOrder[evictIndex];
      if (evicted) {
        this.invalidateResult(evicted);
      }
    }
  }

  private bumpNamespaceGeneration(namespace: string): void {
    const normalized = normalizeNamespace(namespace);
    this.namespaceGeneration.set(
      normalized,
      (this.namespaceGeneration.get(normalized) ?? 0) + 1,
    );
  }

  private getNamespaceGeneration(namespace: string): number {
    return this.namespaceGeneration.get(normalizeNamespace(namespace)) ?? 0;
  }

  private invalidateResult(resultId: string): void {
    this.states.delete(resultId);
    this.removeFromLru(resultId);

    for (const [pendingId, requestKey] of this.requestKeyByPendingId) {
      const state = this.states.get(pendingId);
      if (state?.kind !== "ready") continue;
      if (buildResultCacheId(state.entry.key) !== resultId) continue;
      this.states.delete(pendingId);
      this.notify(requestKey);
    }
  }

  private notify(requestKey: AudioAnalysisRequestKey): void {
    const status = this.getStatus(requestKey);
    for (const listener of this.listeners) {
      listener(requestKey, status);
    }
  }

  private notifyIdle(requestKeys: Iterable<AudioAnalysisRequestKey>): void {
    const idleStatus: AudioAnalysisCacheStatus = { state: "idle" };
    for (const requestKey of new Set(requestKeys)) {
      for (const listener of this.listeners) {
        listener(requestKey, idleStatus);
      }
    }
  }
}

export const audioAnalysisCache = new AudioAnalysisCache();

export function resetAudioAnalysisCacheForSession(namespace: string): void {
  audioAnalysisCache.setNamespace(namespace, { clear: true });
}

export function clearAudioAnalysisCache(namespace?: string): void {
  audioAnalysisCache.clear(namespace);
}
