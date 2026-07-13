import { assetUrl } from "./asset-url";
import { generateWaveformPeaks, type WaveformPeaks } from "./waveform-peaks";

export type WaveformCacheEntry = {
  assetPath: string;
  durationSeconds: number;
  peaks: WaveformPeaks;
};

export type WaveformCacheStatus =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "ready"; entry: WaveformCacheEntry }
  | { state: "error"; error: string; canRetry: boolean };

export type WaveformCacheListener = (assetPath: string, status: WaveformCacheStatus) => void;

type InternalState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; entry: WaveformCacheEntry }
  | { kind: "error"; error: string };

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext {
  if (!sharedCtx) sharedCtx = new AudioContext();
  return sharedCtx;
}

function defaultDecodeAudioData(arrayBuffer: ArrayBuffer): Promise<AudioBuffer> {
  return getAudioContext().decodeAudioData(arrayBuffer.slice(0));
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

  private readonly states = new Map<string, InternalState>();
  private readonly lruOrder: string[] = [];
  private readonly inFlight = new Set<string>();
  private readonly listeners = new Set<WaveformCacheListener>();

  constructor(options?: {
    maxEntries?: number;
    fetchImpl?: typeof fetch;
    decodeAudioData?: (arrayBuffer: ArrayBuffer) => Promise<AudioBuffer>;
    scheduleIdle?: (cb: () => void) => void;
  }) {
    this.maxEntries = options?.maxEntries ?? 32;
    this.fetchImpl = options?.fetchImpl ?? fetch.bind(globalThis);
    this.decodeAudioData = options?.decodeAudioData ?? defaultDecodeAudioData;
    this.scheduleIdle = options?.scheduleIdle ?? defaultScheduleIdle;
  }

  getStatus(assetPath: string): WaveformCacheStatus {
    return toPublicStatus(this.states.get(assetPath));
  }

  request(assetPath: string): WaveformCacheStatus {
    if (!isValidAssetPath(assetPath)) {
      this.setError(assetPath, "Invalid asset path");
      return this.getStatus(assetPath);
    }

    const existing = this.states.get(assetPath);
    if (existing?.kind === "ready") {
      this.touchLru(assetPath);
      return { state: "ready", entry: existing.entry };
    }
    if (existing?.kind === "loading" || this.inFlight.has(assetPath)) {
      return { state: "loading" };
    }
    if (existing?.kind === "error") {
      return this.getStatus(assetPath);
    }

    this.setLoading(assetPath);
    void this.load(assetPath);
    return { state: "loading" };
  }

  retry(assetPath: string): WaveformCacheStatus {
    const existing = this.states.get(assetPath);
    if (existing?.kind !== "error") {
      return this.getStatus(assetPath);
    }

    this.states.delete(assetPath);
    this.removeFromLru(assetPath);
    return this.request(assetPath);
  }

  subscribe(listener: WaveformCacheListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  clear(): void {
    this.states.clear();
    this.lruOrder.length = 0;
    this.inFlight.clear();
  }

  size(): number {
    return this.lruOrder.length;
  }

  private async load(assetPath: string): Promise<void> {
    if (this.inFlight.has(assetPath)) return;
    this.inFlight.add(assetPath);

    try {
      const response = await this.fetchImpl(assetUrl(assetPath));
      if (!response.ok) {
        throw new Error(`Failed to fetch asset: ${response.status}`);
      }

      const arrayBuffer = await response.arrayBuffer();
      const audioBuffer = await this.decodeAudioData(arrayBuffer.slice(0));

      const channelData: Float32Array[] = [];
      for (let channelIndex = 0; channelIndex < audioBuffer.numberOfChannels; channelIndex += 1) {
        channelData.push(audioBuffer.getChannelData(channelIndex));
      }

      const durationSeconds = audioBuffer.duration;
      const sampleRate = audioBuffer.sampleRate;

      await new Promise<void>((resolve, reject) => {
        this.scheduleIdle(() => {
          try {
            const peaks = generateWaveformPeaks(channelData, sampleRate);
            const entry: WaveformCacheEntry = { assetPath, durationSeconds, peaks };
            this.setReady(assetPath, entry);
            resolve();
          } catch (error) {
            reject(error);
          }
        });
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.setError(assetPath, message);
    } finally {
      this.inFlight.delete(assetPath);
    }
  }

  private setLoading(assetPath: string): void {
    this.states.set(assetPath, { kind: "loading" });
    this.notify(assetPath);
  }

  private setReady(assetPath: string, entry: WaveformCacheEntry): void {
    this.states.set(assetPath, { kind: "ready", entry });
    this.touchLru(assetPath);
    this.evictIfNeeded();
    this.notify(assetPath);
  }

  private setError(assetPath: string, error: string): void {
    this.states.set(assetPath, { kind: "error", error });
    this.notify(assetPath);
  }

  private touchLru(assetPath: string): void {
    this.removeFromLru(assetPath);
    this.lruOrder.push(assetPath);
  }

  private removeFromLru(assetPath: string): void {
    const index = this.lruOrder.indexOf(assetPath);
    if (index >= 0) this.lruOrder.splice(index, 1);
  }

  private evictIfNeeded(): void {
    while (this.lruOrder.length > this.maxEntries) {
      const evictIndex = this.lruOrder.findIndex((path) => !this.inFlight.has(path));
      if (evictIndex < 0) break;

      const [evicted] = this.lruOrder.splice(evictIndex, 1);
      if (evicted) this.states.delete(evicted);
    }
  }

  private notify(assetPath: string): void {
    const status = this.getStatus(assetPath);
    for (const listener of this.listeners) {
      listener(assetPath, status);
    }
  }
}

export const waveformCache = new WaveformCache();
