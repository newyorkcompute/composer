import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  waitForAnalysisWithRequest,
  type AudioAnalysisWaitCache,
} from "./chat-tools-analyze-audio";
import {
  AudioAnalysisCache,
  createAudioAnalysisRequestKey,
  requestKeysMatch,
  type AudioAnalysisCacheEntry,
  type AudioAnalysisCacheListener,
  type AudioAnalysisCacheStatus,
  type AudioAnalysisRequestKey,
} from "@/lib/audio/audio-analysis-cache";
import type { AudioAnalysisResult } from "@composer/desktop/shared/audio-analysis-schema";

const SAMPLE_RATE = 48_000;

function encodeWavMono(samples: Float32Array, sampleRate = SAMPLE_RATE): ArrayBuffer {
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeString = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };
  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, dataSize, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(offset, sample * 0x7fff, true);
    offset += 2;
  }
  return buffer;
}

function makeDecode(): (arrayBuffer: ArrayBuffer) => Promise<AudioBuffer> {
  return async (arrayBuffer: ArrayBuffer) => {
    const view = new DataView(arrayBuffer);
    const sampleRate = view.getUint32(24, true);
    const sampleCount = (arrayBuffer.byteLength - 44) / 2;
    const channel = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i += 1) {
      channel[i] = view.getInt16(44 + i * 2, true) / 0x7fff;
    }
    return {
      numberOfChannels: 1,
      length: sampleCount,
      sampleRate,
      duration: sampleCount / sampleRate,
      getChannelData: () => channel,
      copyFromChannel: () => undefined,
      copyToChannel: () => undefined,
    } as AudioBuffer;
  };
}

function minimalResult(sourceRange: {
  startSeconds: number;
  endSeconds: number;
  durationSeconds: number;
}): AudioAnalysisResult {
  return {
    algorithmVersion: 2,
    sourceRange,
    analyzedCoverage: {
      requestedDurationSeconds: sourceRange.durationSeconds,
      analyzedDurationSeconds: sourceRange.durationSeconds,
      method: "full",
    },
    channels: 1,
    sampleRate: SAMPLE_RATE,
    analyzedSampleRate: 22_050,
    peakDbfs: { kind: "measured", value: -6, unit: "dBFS" },
    rmsDbfs: { kind: "measured", value: -12, unit: "dBFS" },
    loudnessDb: {
      kind: "estimated",
      value: -8,
      unit: "dB",
      confidence: 0.4,
      method: "rms-offset",
    },
    silenceRatio: { kind: "measured", value: 0.05, unit: "ratio" },
    transientCount: { kind: "measured", value: 2, unit: "count" },
    transientDensityPerSecond: { kind: "measured", value: 1, unit: "transients/s" },
    bpm: { kind: "unknown", reason: "test" },
    key: { kind: "unknown", reason: "test" },
    chords: { kind: "unknown", reason: "test" },
    spectralCentroidHz: { kind: "measured", value: 1200, unit: "Hz" },
    brightness: { kind: "unknown", reason: "test" },
    waveformLandmarks: [],
    sectionBoundaries: [],
    vocalPresence: { kind: "unknown", reason: "test" },
  };
}

function makeReadyEntry(
  requestKey: AudioAnalysisRequestKey,
  fingerprint: string,
): AudioAnalysisCacheEntry {
  return {
    key: {
      namespace: requestKey.namespace,
      fingerprint,
      startSample: 0,
      endSample: SAMPLE_RATE * 2,
      algorithmVersion: 2,
    },
    result: minimalResult(requestKey.mappedRange),
  };
}

class ControllableWaitCache implements AudioAnalysisWaitCache {
  private readonly listeners = new Set<AudioAnalysisCacheListener>();
  private readonly statuses = new Map<string, AudioAnalysisCacheStatus>();
  readonly cancel = vi.fn((requestKey: AudioAnalysisRequestKey) => {
    this.setStatus(requestKey, { state: "idle" });
  });
  readonly retry = vi.fn((requestKey: AudioAnalysisRequestKey) => {
    this.setStatus(requestKey, { state: "decoding" });
    queueMicrotask(() => {
      this.setStatus(requestKey, {
        state: "ready",
        entry: makeReadyEntry(requestKey, "fp-retry"),
      });
    });
    return this.getStatus(requestKey);
  });
  readonly request = vi.fn(() => ({ status: { state: "decoding" as const }, requestKey: null }));

  subscribe(listener: AudioAnalysisCacheListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getStatus(requestKey: AudioAnalysisRequestKey): AudioAnalysisCacheStatus {
    const id = this.pendingId(requestKey);
    return this.statuses.get(id) ?? { state: "idle" };
  }

  setStatus(requestKey: AudioAnalysisRequestKey, status: AudioAnalysisCacheStatus): void {
    this.statuses.set(this.pendingId(requestKey), status);
    for (const listener of this.listeners) {
      listener(requestKey, status);
    }
  }

  private pendingId(requestKey: AudioAnalysisRequestKey): string {
    return [
      requestKey.namespace,
      requestKey.assetPath,
      requestKey.clipId,
      String(requestKey.mappedRange.startSeconds),
      String(requestKey.mappedRange.endSeconds),
    ].join("\0");
  }
}

const clip = {
  clipId: "c1",
  startBeat: 0,
  durationBeats: 8,
  sourceOffsetBeats: 0,
};
const timeline = { tempoBpm: 120, beatsPerBar: 4 };

describe("waitForAnalysisWithRequest", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("controlled cache timing", () => {
    it("resolves when already ready before startRequest (no missed fast completion)", async () => {
      const cache = new ControllableWaitCache();
      const created = createAudioAnalysisRequestKey({
        namespace: "wait",
        assetPath: "assets/a.wav",
        clip,
        timeline,
      });
      expect(created.ok).toBe(true);
      if (!created.ok) return;
      const { requestKey } = created;
      cache.setStatus(requestKey, {
        state: "ready",
        entry: makeReadyEntry(requestKey, "fp-ready"),
      });

      const startRequest = vi.fn();
      const result = await waitForAnalysisWithRequest(
        cache,
        requestKey,
        startRequest,
        1,
        () => 1,
        5_000,
      );

      expect(result.state).toBe("ready");
      expect(startRequest).not.toHaveBeenCalled();
    });

    it("resolves ready emitted immediately after subscribe via startRequest re-check", async () => {
      const cache = new ControllableWaitCache();
      const created = createAudioAnalysisRequestKey({
        namespace: "wait",
        assetPath: "assets/a.wav",
        clip,
        timeline,
      });
      if (!created.ok) return;
      const { requestKey } = created;

      const startRequest = vi.fn(() => {
        cache.setStatus(requestKey, {
          state: "ready",
          entry: makeReadyEntry(requestKey, "fp-fast"),
        });
      });

      const result = await waitForAnalysisWithRequest(
        cache,
        requestKey,
        startRequest,
        1,
        () => 1,
        5_000,
      );

      expect(startRequest).toHaveBeenCalledTimes(1);
      expect(result.state).toBe("ready");
      if (result.state === "ready") {
        expect(result.entry.result.sourceRange.durationSeconds).toBe(
          requestKey.mappedRange.durationSeconds,
        );
      }
    });

    it("resolves async ready success with exact-range result", async () => {
      const cache = new ControllableWaitCache();
      const created = createAudioAnalysisRequestKey({
        namespace: "wait",
        assetPath: "assets/a.wav",
        clip,
        timeline: { ...timeline, barRange: { startBar: 0, endBar: 1 } },
      });
      if (!created.ok) return;
      const { requestKey } = created;

      const startRequest = vi.fn(() => {
        queueMicrotask(() => {
          cache.setStatus(requestKey, {
            state: "ready",
            entry: makeReadyEntry(requestKey, "fp-partial"),
          });
        });
      });

      const result = await waitForAnalysisWithRequest(
        cache,
        requestKey,
        startRequest,
        1,
        () => 1,
        5_000,
      );

      expect(result.state).toBe("ready");
      if (result.state === "ready") {
        expect(result.entry.result.sourceRange.endSeconds).toBe(
          requestKey.mappedRange.endSeconds,
        );
      }
    });

    it("does not short-circuit on cached errors so startRequest can retry", async () => {
      const cache = new ControllableWaitCache();
      const created = createAudioAnalysisRequestKey({
        namespace: "wait",
        assetPath: "assets/a.wav",
        clip,
        timeline,
      });
      if (!created.ok) return;
      const { requestKey } = created;

      cache.setStatus(requestKey, {
        state: "error",
        error: "Audio could not be decoded. The file may be corrupt or unsupported.",
        canRetry: true,
      });

      const startRequest = vi.fn(() => {
        cache.retry(requestKey);
      });

      const result = await waitForAnalysisWithRequest(
        cache,
        requestKey,
        startRequest,
        1,
        () => 1,
        5_000,
      );

      expect(startRequest).toHaveBeenCalledTimes(1);
      expect(cache.retry).toHaveBeenCalledWith(requestKey);
      expect(result.state).toBe("ready");
    });

    it("rejects actionable cache errors", async () => {
      const cache = new ControllableWaitCache();
      const created = createAudioAnalysisRequestKey({
        namespace: "wait",
        assetPath: "assets/a.wav",
        clip,
        timeline,
      });
      if (!created.ok) return;
      const { requestKey } = created;

      const startRequest = vi.fn(() => {
        cache.setStatus(requestKey, {
          state: "error",
          error: "Audio could not be decoded. The file may be corrupt or unsupported.",
          canRetry: true,
        });
      });

      const result = await waitForAnalysisWithRequest(
        cache,
        requestKey,
        startRequest,
        1,
        () => 1,
        5_000,
      );

      expect(result.state).toBe("error");
      if (result.state === "error") {
        expect(result.canRetry).toBe(true);
        expect(result.error).toContain("decoded");
      }
    });

    it("times out and cleans up when no cache events arrive", async () => {
      vi.useFakeTimers();
      const cache = new ControllableWaitCache();
      const created = createAudioAnalysisRequestKey({
        namespace: "wait",
        assetPath: "assets/a.wav",
        clip,
        timeline,
      });
      if (!created.ok) return;
      const { requestKey } = created;

      cache.setStatus(requestKey, { state: "decoding" });
      const startRequest = vi.fn();

      const waitPromise = waitForAnalysisWithRequest(
        cache,
        requestKey,
        startRequest,
        1,
        () => 1,
        200,
      );

      await vi.advanceTimersByTimeAsync(250);
      const result = await waitPromise;

      expect(result.state).toBe("error");
      if (result.state === "error") {
        expect(result.error).toContain("timed out");
      }
      expect(cache.cancel).toHaveBeenCalledWith(requestKey);
    });

    it("cancels when projectGeneration changes without cache events", async () => {
      vi.useFakeTimers();
      const cache = new ControllableWaitCache();
      const created = createAudioAnalysisRequestKey({
        namespace: "wait",
        assetPath: "assets/a.wav",
        clip,
        timeline,
      });
      if (!created.ok) return;
      const { requestKey } = created;

      cache.setStatus(requestKey, { state: "analyzing" });
      let generation = 1;

      const waitPromise = waitForAnalysisWithRequest(
        cache,
        requestKey,
        () => undefined,
        1,
        () => generation,
        60_000,
      );

      generation = 2;
      await vi.advanceTimersByTimeAsync(150);
      const result = await waitPromise;

      expect(result.state).toBe("error");
      if (result.state === "error") {
        expect(result.error).toContain("cancelled");
      }
      expect(cache.cancel).toHaveBeenCalledWith(requestKey);
    });

    it("does not cross-resolve concurrent waits for different exact ranges", async () => {
      const cache = new ControllableWaitCache();
      const full = createAudioAnalysisRequestKey({
        namespace: "wait",
        assetPath: "assets/a.wav",
        clip,
        timeline,
      });
      const partial = createAudioAnalysisRequestKey({
        namespace: "wait",
        assetPath: "assets/a.wav",
        clip,
        timeline: { ...timeline, barRange: { startBar: 0, endBar: 1 } },
      });
      if (!full.ok || !partial.ok) return;

      const startFull = vi.fn(() => {
        queueMicrotask(() => {
          cache.setStatus(full.requestKey, {
            state: "ready",
            entry: makeReadyEntry(full.requestKey, "fp-full"),
          });
        });
      });
      const startPartial = vi.fn(() => {
        queueMicrotask(() => {
          cache.setStatus(partial.requestKey, {
            state: "ready",
            entry: makeReadyEntry(partial.requestKey, "fp-partial"),
          });
        });
      });

      const [fullResult, partialResult] = await Promise.all([
        waitForAnalysisWithRequest(cache, full.requestKey, startFull, 1, () => 1, 5_000),
        waitForAnalysisWithRequest(cache, partial.requestKey, startPartial, 1, () => 1, 5_000),
      ]);

      expect(fullResult.state).toBe("ready");
      expect(partialResult.state).toBe("ready");
      if (fullResult.state === "ready" && partialResult.state === "ready") {
        expect(fullResult.entry.result.sourceRange.endSeconds).toBe(4);
        expect(partialResult.entry.result.sourceRange.endSeconds).toBe(2);
        expect(
          requestKeysMatch(full.requestKey, partial.requestKey),
        ).toBe(false);
      }
    });
  });

  describe("real AudioAnalysisCache plumbing", () => {
    let cache: AudioAnalysisCache;

    beforeEach(() => {
      const wav = encodeWavMono(new Float32Array(SAMPLE_RATE).fill(0.2));
      cache = new AudioAnalysisCache({
        fetchImpl: vi.fn(async () => new Response(wav.slice(0), { status: 200 })) as typeof fetch,
        decodeAudioData: makeDecode(),
        scheduleIdle: (cb) => cb(),
      });
      cache.setNamespace("real-wait", { clear: true });
    });

    it("completes through real cache load with exact-range ready result", async () => {
      const created = createAudioAnalysisRequestKey({
        namespace: "real-wait",
        assetPath: "assets/a.wav",
        clip,
        timeline,
      });
      if (!created.ok) return;
      const { requestKey } = created;

      const result = await waitForAnalysisWithRequest(
        cache,
        requestKey,
        () => {
          cache.request({
            assetPath: "assets/a.wav",
            clip,
            timeline,
            namespace: "real-wait",
          });
        },
        1,
        () => 1,
        10_000,
      );

      expect(result.state).toBe("ready");
      if (result.state === "ready") {
        expect(result.entry.result.sourceRange.durationSeconds).toBe(
          requestKey.mappedRange.durationSeconds,
        );
      }
    });
  });
});
