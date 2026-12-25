import { generateWaveformPeaksWithWorker } from "./waveform-peaks-worker-client";
import { type GenerateWaveformPeaksOptions, type WaveformPeaks } from "./waveform-peaks";
import { assetUrl } from "./asset-url";
import {
  getSharedByteCache,
  type WaveformAssetByteCache,
} from "./waveform-byte-cache-bridge";

export type { WaveformAssetByteCache };
export { bindWaveformAssetByteCache } from "./waveform-byte-cache-bridge";

export type GenerateWaveformPeaksFn = (
  channelData: Float32Array[],
  sampleRate: number,
  options?: GenerateWaveformPeaksOptions,
) => Promise<WaveformPeaks>;

export type WaveformCacheEntry = {
  namespace: string;
  assetPath: string;
  durationSeconds: number;
  peaks: WaveformPeaks;
};

export type WaveformCacheStatus =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "ready"; entry: WaveformCacheEntry }
  | { state: "error"; error: string; canRetry: boolean };

export type WaveformCacheListener = (status: WaveformCacheStatus) => void;

type InternalState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; entry: WaveformCacheEntry }
  | { kind: "error"; error: string };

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

function isValidAssetPath(assetPath: string): boolean {
  return assetPath.trim().length > 0;
}

function normalizeNamespace(namespace?: string): string {
  const trimmed = namespace?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : DEFAULT_NAMESPACE;
}

function cacheId(namespace: string, assetPath: string): string {
  return `${namespace}\0${assetPath}`;
}

function toPublicStatus(state: InternalState | undefined): WaveformCacheStatus {
  if (!state || state.kind === "idle") return { state: "idle" };
  if (state.kind === "loading") return { state: "loading" };
  if (state.kind === "ready") return { state: "ready", entry: state.entry };
  return { state: "error", error: state.error, canRetry: true };
}

export class WaveformCache {
  private readonly maxEntries: number;
  private readonly fetchImpl: typeof fetch;
  private readonly decodeAudioData: (arrayBuffer: ArrayBuffer) => Promise<AudioBuffer>;
  private readonly scheduleIdle: (cb: () => void) => void;
  private readonly generateWaveformPeaks: GenerateWaveformPeaksFn;

  private generation = 0;
  private activeNamespace = DEFAULT_NAMESPACE;
  private readonly states = new Map<string, InternalState>();
  private readonly lruOrder: string[] = [];
  private readonly inFlight = new Set<string>();
  private readonly listeners = new Map<string, Set<WaveformCacheListener>>();

  constructor(options?: {
    maxEntries?: number;
    fetchImpl?: typeof fetch;
    decodeAudioData?: (arrayBuffer: ArrayBuffer) => Promise<AudioBuffer>;
    scheduleIdle?: (cb: () => void) => void;
    generateWaveformPeaks?: GenerateWaveformPeaksFn;
  }) {
    this.maxEntries = options?.maxEntries ?? 32;
    this.fetchImpl = options?.fetchImpl ?? fetch.bind(globalThis);
    this.decodeAudioData = options?.decodeAudioData ?? defaultDecodeAudioData;
    this.scheduleIdle = options?.scheduleIdle ?? defaultScheduleIdle;
    this.generateWaveformPeaks = options?.generateWaveformPeaks ?? generateWaveformPeaksWithWorker;
  }

  getNamespace(): string {
    return this.activeNamespace;
  }

  /**
   * Switch the active namespace. In-flight loads from prior generations are
   * invalidated and will not repopulate the cache after `clear`.
   */
  setNamespace(namespace: string, options?: { clear?: boolean }): void {
    const nextNamespace = normalizeNamespace(namespace);
    const shouldClear = options?.clear ?? true;
    this.activeNamespace = nextNamespace;
    getSharedByteCache()?.setNamespace(nextNamespace, { clear: false });
    if (shouldClear) {
      this.clear();
    }
  }

  getGeneration(): number {
    return this.generation;
  }

  getStatus(assetPath: string, options?: { namespace?: string }): WaveformCacheStatus {
    const namespace = normalizeNamespace(options?.namespace ?? this.activeNamespace);
    return toPublicStatus(this.states.get(cacheId(namespace, assetPath)));
  }

  request(assetPath: string, options?: { namespace?: string }): WaveformCacheStatus {
    const namespace = normalizeNamespace(options?.namespace ?? this.activeNamespace);
    const id = cacheId(namespace, assetPath);

    if (!isValidAssetPath(assetPath)) {
      this.setError(namespace, assetPath, "Invalid asset path");
      return this.getStatus(assetPath, { namespace });
    }

    const existing = this.states.get(id);
    if (existing?.kind === "ready") {
      this.touchLru(id);
      return { state: "ready", entry: existing.entry };
    }
    if (existing?.kind === "loading" || this.inFlight.has(id)) {
      return { state: "loading" };
    }
    if (existing?.kind === "error") {
      return this.getStatus(assetPath, { namespace });
    }

    this.setLoading(namespace, assetPath);
    void this.load(namespace, assetPath);
    return { state: "loading" };
  }

  retry(assetPath: string, options?: { namespace?: string }): WaveformCacheStatus {
    const namespace = normalizeNamespace(options?.namespace ?? this.activeNamespace);
    const id = cacheId(namespace, assetPath);
    const existing = this.states.get(id);
    if (existing?.kind !== "error") {
      return this.getStatus(assetPath, { namespace });
    }

    this.states.delete(id);
    this.removeFromLru(id);
    return this.request(assetPath, { namespace });
  }

  /** Follow one file. Its waveform stays in the cache for as long as anyone does. */
  subscribe(
    assetPath: string,
    listener: WaveformCacheListener,
    options?: { namespace?: string },
  ): () => void {
    const id = cacheId(normalizeNamespace(options?.namespace ?? this.activeNamespace), assetPath);
    const listeners = this.listeners.get(id) ?? new Set();
    this.listeners.set(id, listeners.add(listener));
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0 && this.listeners.get(id) === listeners) this.listeners.delete(id);
    };
  }

  /**
   * Clear cached entries and invalidate in-flight loads. Optional namespace
   * scopes the wipe; omit to clear every namespace.
   */
  clear(namespace?: string): void {
    this.generation += 1;
    getSharedByteCache()?.clear(namespace);

    if (namespace === undefined) {
      const evictedIds = [...this.lruOrder];
      this.states.clear();
      this.lruOrder.length = 0;
      this.inFlight.clear();
      for (const id of evictedIds) {
        this.notifyId(id);
      }
      return;
    }

    const normalized = normalizeNamespace(namespace);
    const prefix = `${normalized}\0`;
    const evictedIds: string[] = [];

    for (const id of [...this.lruOrder]) {
      if (!id.startsWith(prefix)) continue;
      evictedIds.push(id);
      this.states.delete(id);
      this.removeFromLru(id);
      this.inFlight.delete(id);
    }

    for (const id of evictedIds) {
      this.notifyId(id);
    }
  }

  size(namespace?: string): number {
    if (namespace === undefined) {
      return this.lruOrder.length;
    }
    const prefix = `${normalizeNamespace(namespace)}\0`;
    return this.lruOrder.filter((id) => id.startsWith(prefix)).length;
  }

  private async load(namespace: string, assetPath: string): Promise<void> {
    const id = cacheId(namespace, assetPath);
    if (this.inFlight.has(id)) return;

    const loadGeneration = this.generation;
    this.inFlight.add(id);

    const isStale = () => loadGeneration !== this.generation;

    try {
      const byteCache = getSharedByteCache();
      const arrayBuffer = byteCache
        ? await byteCache.fetchBytes(namespace, assetPath, this.fetchImpl)
        : await (async () => {
            const response = await this.fetchImpl(assetUrl(assetPath));
            if (!response.ok) {
              throw new Error(`Failed to fetch asset: ${response.status}`);
            }
            return response.arrayBuffer();
          })();
      if (isStale()) return;

      const audioBuffer = await this.decodeAudioData(arrayBuffer);
      if (isStale()) return;

      const channelData: Float32Array[] = [];
      for (let channelIndex = 0; channelIndex < audioBuffer.numberOfChannels; channelIndex += 1) {
        channelData.push(audioBuffer.getChannelData(channelIndex));
      }

      const durationSeconds = audioBuffer.duration;
      const sampleRate = audioBuffer.sampleRate;

      const peaks = await this.generateWaveformPeaks(channelData, sampleRate, {
        scheduleYield: () =>
          new Promise<void>((resolve) => {
            this.scheduleIdle(() => resolve());
          }),
        shouldAbort: isStale,
      });

      if (isStale()) return;

      const entry: WaveformCacheEntry = { namespace, assetPath, durationSeconds, peaks };
      this.setReady(id, entry);
    } catch (error) {
      if (isStale()) return;
      const message = error instanceof Error ? error.message : String(error);
      this.setError(namespace, assetPath, message);
    } finally {
      this.inFlight.delete(id);
    }
  }

  private setLoading(namespace: string, assetPath: string): void {
    const id = cacheId(namespace, assetPath);
    this.states.set(id, { kind: "loading" });
    this.notify(namespace, assetPath);
  }

  private setReady(id: string, entry: WaveformCacheEntry): void {
    this.states.set(id, { kind: "ready", entry });
    this.touchLru(id);
    this.evictIfNeeded();
    this.notify(entry.namespace, entry.assetPath);
  }

  private setError(namespace: string, assetPath: string, error: string): void {
    const id = cacheId(namespace, assetPath);
    this.states.set(id, { kind: "error", error });
    this.notify(namespace, assetPath);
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
      const evictIndex = this.lruOrder.findIndex(
        (id) => !this.inFlight.has(id) && !this.listeners.has(id),
      );
      if (evictIndex < 0) break;

      const [evicted] = this.lruOrder.splice(evictIndex, 1);
      if (evicted) {
        this.states.delete(evicted);
        this.notifyId(evicted);
      }
    }
  }

  private notify(namespace: string, assetPath: string): void {
    this.notifyId(cacheId(namespace, assetPath));
  }

  private notifyId(id: string): void {
    const status = toPublicStatus(this.states.get(id));
    for (const listener of this.listeners.get(id) ?? []) listener(status);
  }
}

export const waveformCache = new WaveformCache();

/**
 * Integration hook: call when opening/closing a project or session so
 * project-relative asset paths cannot satisfy requests in a new context.
 */
export function resetWaveformCacheForSession(namespace: string): void {
  const byteCache = getSharedByteCache();
  byteCache?.setNamespace(namespace, { clear: true });
  waveformCache.setNamespace(namespace, { clear: true });
}

/**
 * Integration hook: invalidate all cached waveforms (e.g. on project unload).
 */
export function clearWaveformCache(namespace?: string): void {
  getSharedByteCache()?.clear(namespace);
  waveformCache.clear(namespace);
}
