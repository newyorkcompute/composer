import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  AudioAnalysisCache,
  buildAnalyzedCoverage,
  buildResultCacheId,
  createAudioAnalysisRequestKey,
  requestKeysMatch,
  sanitizeAnalysisErrorMessage,
  type AudioAnalysisCacheStatus,
  type AudioAnalysisRequestKey,
} from "./audio-analysis-cache";
import { MAX_ANALYSIS_DURATION_SECONDS } from "@composer/desktop/shared/audio-analysis-schema";
import { MAX_IMPORT_FILE_BYTES } from "@composer/desktop/shared/import-limits";
import { fallbackFingerprint } from "./asset-byte-fingerprint";
import { AssetByteCache } from "./asset-byte-cache";
import {
  bindWaveformAssetByteCache,
  getSharedByteCache,
} from "./waveform-byte-cache-bridge";

const SAMPLE_RATE = 48_000;

function encodeWavMono(samples: Float32Array, sampleRate = SAMPLE_RATE): ArrayBuffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = samples.length * blockAlign;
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
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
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

const TEST_WAIT_TIMEOUT_MS = 5_000;

async function waitForRequestStatus(
  cache: AudioAnalysisCache,
  requestKey: AudioAnalysisRequestKey,
  predicate: (status: AudioAnalysisCacheStatus) => boolean,
  timeoutMs = TEST_WAIT_TIMEOUT_MS,
): Promise<AudioAnalysisCacheStatus> {
  const immediate = cache.getStatus(requestKey);
  if (predicate(immediate)) return immediate;

  return new Promise((resolve, reject) => {
    let settled = false;

    const finish = (status: AudioAnalysisCacheStatus) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutHandle);
      unsubscribe();
      resolve(status);
    };

    const timeoutHandle = setTimeout(() => {
      if (settled) return;
      settled = true;
      unsubscribe();
      reject(new Error("Timed out waiting for audio analysis request status."));
    }, timeoutMs);

    const unsubscribe = cache.subscribe((eventKey, status) => {
      if (!requestKeysMatch(eventKey, requestKey)) return;
      if (!predicate(status)) return;
      finish(status);
    });

    const afterSubscribe = cache.getStatus(requestKey);
    if (predicate(afterSubscribe)) {
      finish(afterSubscribe);
    }
  });
}

/** Resolves on the next turn, after promise continuations the cache already queued. */
function drainQueuedWork(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function detachArrayBuffer(arrayBuffer: ArrayBuffer): void {
  const { port1, port2 } = new MessageChannel();
  port2.onmessage = () => undefined;
  port1.postMessage(arrayBuffer, [arrayBuffer]);
  port1.close();
  port2.close();
}

function makeDecode(): (arrayBuffer: ArrayBuffer) => Promise<AudioBuffer> {
  return async (arrayBuffer: ArrayBuffer) => {
    const view = new DataView(arrayBuffer);
    const sampleRate = view.getUint32(24, true);
    const dataOffset = 44;
    const sampleCount = (arrayBuffer.byteLength - dataOffset) / 2;
    const channel = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i += 1) {
      channel[i] = view.getInt16(dataOffset + i * 2, true) / 0x7fff;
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

describe("createAudioAnalysisRequestKey", () => {
  it("maps clip range to a stable request key", () => {
    const created = createAudioAnalysisRequestKey({
      namespace: "ns",
      assetPath: "assets/a.wav",
      clip: {
        clipId: "c1",
        startBeat: 0,
        durationBeats: 8,
        sourceOffsetBeats: 0,
      },
      timeline: { tempoBpm: 120, beatsPerBar: 4 },
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.requestKey.mappedRange.durationSeconds).toBe(4);
  });
});

describe("sanitizeAnalysisErrorMessage", () => {
  it("hides raw decode errors", () => {
    expect(sanitizeAnalysisErrorMessage(new Error("EncodingError: decode failed"))).toBe(
      "Audio could not be decoded. The file may be corrupt or unsupported.",
    );
  });

  it("replaces unknown internal errors with a generic message", () => {
    expect(
      sanitizeAnalysisErrorMessage(new Error("C:\\Users\\secret\\asset.wav failed in worker")),
    ).toBe("Audio analysis failed.");
  });

  it("preserves user-safe validation messages", () => {
    expect(
      sanitizeAnalysisErrorMessage(
        new Error(
          "The selected bar range must lie fully inside one audio clip for analysis.",
        ),
      ),
    ).toBe("The selected bar range must lie fully inside one audio clip for analysis.");
  });
});

describe("AudioAnalysisCache", () => {
  let cache: AudioAnalysisCache;
  let fetchCount: number;
  let fetchImpl: typeof fetch;

  beforeEach(() => {
    fetchCount = 0;
    const mono = new Float32Array(SAMPLE_RATE).fill(0.2);
    const wav = encodeWavMono(mono);
    const wavMap = new Map([["assets/a.wav", wav]]);
    fetchImpl = vi.fn(async (_input: RequestInfo | URL) => {
      fetchCount += 1;
      const url = String(_input);
      const path = url.includes("assets/a.wav") ? "assets/a.wav" : "assets/a.wav";
      const body = wavMap.get(path)!;
      return new Response(body.slice(0), { status: 200 });
    }) as typeof fetch;
    cache = new AudioAnalysisCache({
      maxEntries: 4,
      fetchImpl,
      decodeAudioData: makeDecode(),
      scheduleIdle: (cb) => cb(),
    });
    cache.setNamespace("ns-1", { clear: true });
  });

  afterEach(() => {
    bindWaveformAssetByteCache(null);
    vi.restoreAllMocks();
  });

  const clip = {
    clipId: "c1",
    startBeat: 0,
    durationBeats: 4,
    sourceOffsetBeats: 0,
  };
  const timeline = { tempoBpm: 120, beatsPerBar: 4 };

  it("dedupes concurrent fingerprint revalidation fetches", async () => {
    const first = cache.request({ assetPath: "assets/a.wav", clip, timeline, namespace: "ns-1" });
    cache.request({ assetPath: "assets/a.wav", clip, timeline, namespace: "ns-1" });
    expect(first.requestKey).not.toBeNull();
    await waitForRequestStatus(cache, first.requestKey!, (status) => status.state === "ready");
    expect(fetchCount).toBe(1);
  });

  it("reuses decoded DSP result after revalidation when fingerprint unchanged", async () => {
    let decodeCount = 0;
    const trackingDecode = vi.fn(async (arrayBuffer: ArrayBuffer) => {
      decodeCount += 1;
      return makeDecode()(arrayBuffer);
    });

    const trackingCache = new AudioAnalysisCache({
      maxEntries: 4,
      fetchImpl,
      decodeAudioData: trackingDecode,
      scheduleIdle: (cb) => cb(),
    });
    trackingCache.setNamespace("reuse-ns", { clear: true });

    const first = trackingCache.request({
      assetPath: "assets/a.wav",
      clip,
      timeline,
      namespace: "reuse-ns",
    });
    expect(first.requestKey).not.toBeNull();
    await waitForRequestStatus(
      trackingCache,
      first.requestKey!,
      (status) => status.state === "ready",
    );
    expect(decodeCount).toBe(1);
    const fetchAfterFirst = fetchCount;

    const second = trackingCache.request({
      assetPath: "assets/a.wav",
      clip,
      timeline,
      namespace: "reuse-ns",
    });
    expect(second.status.state).toBe("decoding");
    await waitForRequestStatus(
      trackingCache,
      first.requestKey!,
      (status) => status.state === "ready",
    );

    expect(fetchCount).toBe(fetchAfterFirst + 1);
    expect(decodeCount).toBe(1);
    expect(trackingCache.getStatus(first.requestKey!).state).toBe("ready");
  });

  it("retry succeeds after a failing decode then valid asset", async () => {
    let failOnce = true;
    const badFetch = vi.fn(async () => {
      if (failOnce) {
        failOnce = false;
        return new Response(new ArrayBuffer(8), { status: 200 });
      }
      const mono = new Float32Array(SAMPLE_RATE).fill(0.2);
      return new Response(encodeWavMono(mono), { status: 200 });
    }) as typeof fetch;

    const retryCache = new AudioAnalysisCache({
      fetchImpl: badFetch,
      decodeAudioData: makeDecode(),
      scheduleIdle: (cb) => cb(),
    });
    retryCache.setNamespace("retry-ns", { clear: true });

    const { requestKey } = retryCache.request({
      assetPath: "assets/a.wav",
      clip,
      timeline,
      namespace: "retry-ns",
    });
    expect(requestKey).not.toBeNull();
    await waitForRequestStatus(retryCache, requestKey!, (status) => status.state === "error");
    expect(retryCache.getStatus(requestKey!).state).toBe("error");

    const retryStatus = retryCache.retry(requestKey!);
    expect(retryStatus.state === "decoding" || retryStatus.state === "ready").toBe(true);
    await waitForRequestStatus(retryCache, requestKey!, (status) => status.state === "ready");
    expect(retryCache.getStatus(requestKey!).state).toBe("ready");
  });

  it("invalidates stale entries when asset bytes change", async () => {
    const monoA = new Float32Array(SAMPLE_RATE).fill(0.2);
    const monoB = new Float32Array(SAMPLE_RATE).fill(0.5);
    const wavA = encodeWavMono(monoA);
    const wavB = encodeWavMono(monoB);
    let useB = false;
    const mutableFetch = vi.fn(async () =>
      new Response((useB ? wavB : wavA).slice(0), { status: 200 }),
    ) as typeof fetch;

    const mutableCache = new AudioAnalysisCache({
      fetchImpl: mutableFetch,
      decodeAudioData: makeDecode(),
      scheduleIdle: (cb) => cb(),
    });
    mutableCache.setNamespace("mut", { clear: true });

    const { requestKey } = mutableCache.request({
      assetPath: "assets/a.wav",
      clip,
      timeline,
      namespace: "mut",
    });
    expect(requestKey).not.toBeNull();
    await waitForRequestStatus(mutableCache, requestKey!, (status) => status.state === "ready");
    const first = mutableCache.getStatus(requestKey!);
    expect(first.state).toBe("ready");

    useB = true;
    const refreshed = mutableCache.request({
      assetPath: "assets/a.wav",
      clip,
      timeline,
      namespace: "mut",
    });
    expect(refreshed.status.state).toBe("decoding");
    await waitForRequestStatus(mutableCache, requestKey!, (status) => status.state === "ready");
    const second = mutableCache.getStatus(requestKey!);
    expect(second.state).toBe("ready");
    if (second.state === "ready" && first.state === "ready") {
      expect(second.entry.key.fingerprint).not.toBe(first.entry.key.fingerprint);
    }
  });

  it("revalidates fingerprints without revoking shared playback blob URLs", async () => {
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => "blob:playback-a"),
      revokeObjectURL,
    });

    const monoA = new Float32Array(SAMPLE_RATE).fill(0.2);
    const monoB = new Float32Array(SAMPLE_RATE).fill(0.5);
    const wavA = encodeWavMono(monoA);
    const wavB = encodeWavMono(monoB);
    let useB = false;
    const mutableFetch = vi.fn(async () =>
      new Response((useB ? wavB : wavA).slice(0), { status: 200 }),
    ) as typeof fetch;

    const byteCache = new AssetByteCache({ fetchImpl: mutableFetch });
    bindWaveformAssetByteCache(byteCache);

    const playbackUrl = await byteCache.getBlobUrl("blob-ns", "assets/a.wav");
    expect(playbackUrl).toBe("blob:playback-a");
    expect(revokeObjectURL).not.toHaveBeenCalled();

    const analysisCache = new AudioAnalysisCache({
      fetchImpl: mutableFetch,
      decodeAudioData: makeDecode(),
      scheduleIdle: (cb) => cb(),
    });
    analysisCache.setNamespace("blob-ns", { clear: true });

    const { requestKey } = analysisCache.request({
      assetPath: "assets/a.wav",
      clip,
      timeline,
      namespace: "blob-ns",
    });
    expect(requestKey).not.toBeNull();
    await waitForRequestStatus(analysisCache, requestKey!, (status) => status.state === "ready");
    const first = analysisCache.getStatus(requestKey!);
    expect(first.state).toBe("ready");
    expect(revokeObjectURL).not.toHaveBeenCalled();

    useB = true;
    const refreshed = analysisCache.request({
      assetPath: "assets/a.wav",
      clip,
      timeline,
      namespace: "blob-ns",
    });
    expect(refreshed.status.state).toBe("decoding");
    await waitForRequestStatus(analysisCache, requestKey!, (status) => status.state === "ready");
    const second = analysisCache.getStatus(requestKey!);
    expect(second.state).toBe("ready");
    expect(revokeObjectURL).not.toHaveBeenCalled();
    if (second.state === "ready" && first.state === "ready") {
      expect(second.entry.key.fingerprint).not.toBe(first.entry.key.fingerprint);
    }
    expect(getSharedByteCache()).toBe(byteCache);
  });

  it("decodes fresh bytes for a new range when playback cache is stale", async () => {
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => "blob:playback-stale"),
      revokeObjectURL,
    });

    const monoA = new Float32Array(SAMPLE_RATE).fill(0.2);
    const monoB = new Float32Array(SAMPLE_RATE).fill(0.5);
    const wavA = encodeWavMono(monoA);
    const wavB = encodeWavMono(monoB);

    const playbackFetch = vi.fn(async () => new Response(wavA.slice(0), { status: 200 })) as typeof fetch;
    const analysisFetch = vi.fn(async () => new Response(wavB.slice(0), { status: 200 })) as typeof fetch;

    const byteCache = new AssetByteCache({ fetchImpl: playbackFetch });
    bindWaveformAssetByteCache(byteCache);
    await byteCache.getBlobUrl("stale-ns", "assets/a.wav");
    expect(revokeObjectURL).not.toHaveBeenCalled();

    const decodedSamplePeaks: number[] = [];
    const trackingDecode = vi.fn(async (arrayBuffer: ArrayBuffer) => {
      const view = new DataView(arrayBuffer);
      decodedSamplePeaks.push(view.getInt16(44, true) / 0x7fff);
      return makeDecode()(arrayBuffer);
    });

    const analysisCache = new AudioAnalysisCache({
      fetchImpl: analysisFetch,
      decodeAudioData: trackingDecode,
      scheduleIdle: (cb) => cb(),
    });
    analysisCache.setNamespace("stale-ns", { clear: true });

    const fullClip = { ...clip, durationBeats: 8 };
    const partialTimeline = { ...timeline, barRange: { startBar: 0, endBar: 1 } };

    const fullCreated = createAudioAnalysisRequestKey({
      namespace: "stale-ns",
      assetPath: "assets/a.wav",
      clip: fullClip,
      timeline,
    });
    const partialCreated = createAudioAnalysisRequestKey({
      namespace: "stale-ns",
      assetPath: "assets/a.wav",
      clip: fullClip,
      timeline: partialTimeline,
    });
    expect(fullCreated.ok && partialCreated.ok).toBe(true);
    if (!fullCreated.ok || !partialCreated.ok) return;

    analysisCache.request({
      assetPath: "assets/a.wav",
      clip: fullClip,
      timeline,
      namespace: "stale-ns",
    });
    await waitForRequestStatus(analysisCache, fullCreated.requestKey, (s) => s.state === "ready");
    expect(decodedSamplePeaks).toHaveLength(1);
    expect(decodedSamplePeaks[0]).toBeCloseTo(0.5, 1);

    analysisCache.request({
      assetPath: "assets/a.wav",
      clip: fullClip,
      timeline: partialTimeline,
      namespace: "stale-ns",
    });
    await waitForRequestStatus(
      analysisCache,
      partialCreated.requestKey,
      (s) => s.state === "ready",
    );
    const partialStatus = analysisCache.getStatus(partialCreated.requestKey);
    expect(partialStatus.state).toBe("ready");
    expect(decodedSamplePeaks).toHaveLength(2);
    expect(decodedSamplePeaks[1]).toBeCloseTo(0.5, 1);
    expect(decodedSamplePeaks[1]).not.toBeCloseTo(0.2, 1);
    if (partialStatus.state === "ready") {
      const fullStatus = analysisCache.getStatus(fullCreated.requestKey);
      if (fullStatus.state === "ready") {
        expect(partialStatus.entry.key.fingerprint).toBe(fullStatus.entry.key.fingerprint);
      }
    }
    expect(revokeObjectURL).not.toHaveBeenCalled();
    expect(playbackFetch).toHaveBeenCalledTimes(1);
    expect(analysisFetch).toHaveBeenCalledTimes(2);
  });

  it("gives each concurrent range an owned fresh-bytes copy when decode detaches buffers", async () => {
    const mono = new Float32Array(SAMPLE_RATE).fill(0.5);
    const wav = encodeWavMono(mono);
    let networkFetchCount = 0;
    const countingFetch = vi.fn(async () => {
      networkFetchCount += 1;
      return new Response(wav.slice(0), { status: 200 });
    }) as typeof fetch;

    const decodeBuffers: ArrayBuffer[] = [];
    const detachingDecode = vi.fn(async (arrayBuffer: ArrayBuffer) => {
      expect(arrayBuffer.byteLength).toBeGreaterThan(0);
      decodeBuffers.push(arrayBuffer);
      const decoded = await makeDecode()(arrayBuffer);
      detachArrayBuffer(arrayBuffer);
      expect(arrayBuffer.byteLength).toBe(0);
      return decoded;
    });

    const concurrentCache = new AudioAnalysisCache({
      fetchImpl: countingFetch,
      decodeAudioData: detachingDecode,
      scheduleIdle: (cb) => cb(),
    });
    concurrentCache.setNamespace("concurrent", { clear: true });

    const fullClip = { ...clip, durationBeats: 8 };
    const partialTimeline = { ...timeline, barRange: { startBar: 0, endBar: 1 } };
    const fullCreated = createAudioAnalysisRequestKey({
      namespace: "concurrent",
      assetPath: "assets/a.wav",
      clip: fullClip,
      timeline,
    });
    const partialCreated = createAudioAnalysisRequestKey({
      namespace: "concurrent",
      assetPath: "assets/a.wav",
      clip: fullClip,
      timeline: partialTimeline,
    });
    expect(fullCreated.ok && partialCreated.ok).toBe(true);
    if (!fullCreated.ok || !partialCreated.ok) return;

    concurrentCache.request({
      assetPath: "assets/a.wav",
      clip: fullClip,
      timeline,
      namespace: "concurrent",
    });
    concurrentCache.request({
      assetPath: "assets/a.wav",
      clip: fullClip,
      timeline: partialTimeline,
      namespace: "concurrent",
    });

    await Promise.all([
      waitForRequestStatus(concurrentCache, fullCreated.requestKey, (s) => s.state === "ready"),
      waitForRequestStatus(
        concurrentCache,
        partialCreated.requestKey,
        (s) => s.state === "ready",
      ),
    ]);
    await vi.waitFor(() => {
      expect(detachingDecode).toHaveBeenCalledTimes(2);
    });

    expect(networkFetchCount).toBe(1);
    expect(detachingDecode).toHaveBeenCalledTimes(2);
    expect(decodeBuffers).toHaveLength(2);
    expect(decodeBuffers[0]).not.toBe(decodeBuffers[1]);
    expect(concurrentCache.getStatus(fullCreated.requestKey).state).toBe("ready");
    expect(concurrentCache.getStatus(partialCreated.requestKey).state).toBe("ready");
  });

  it("does not corrupt a concurrent fresh fetch waiter when one range is cancelled", async () => {
    const mono = new Float32Array(SAMPLE_RATE).fill(0.5);
    const wav = encodeWavMono(mono);
    let networkFetchCount = 0;
    let resolveFetch: ((response: Response) => void) | undefined;
    const fetchGate = new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    });
    const gatedFetch = vi.fn(async () => {
      networkFetchCount += 1;
      return fetchGate;
    }) as typeof fetch;

    const decodeBuffers: ArrayBuffer[] = [];
    const detachingDecode = vi.fn(async (arrayBuffer: ArrayBuffer) => {
      expect(arrayBuffer.byteLength).toBeGreaterThan(0);
      decodeBuffers.push(arrayBuffer);
      const decoded = await makeDecode()(arrayBuffer);
      detachArrayBuffer(arrayBuffer);
      return decoded;
    });

    const gatedCache = new AudioAnalysisCache({
      fetchImpl: gatedFetch,
      decodeAudioData: detachingDecode,
      scheduleIdle: (cb) => cb(),
    });
    gatedCache.setNamespace("cancel-concurrent", { clear: true });

    const fullClip = { ...clip, durationBeats: 8 };
    const partialTimeline = { ...timeline, barRange: { startBar: 0, endBar: 1 } };
    const fullCreated = createAudioAnalysisRequestKey({
      namespace: "cancel-concurrent",
      assetPath: "assets/a.wav",
      clip: fullClip,
      timeline,
    });
    const partialCreated = createAudioAnalysisRequestKey({
      namespace: "cancel-concurrent",
      assetPath: "assets/a.wav",
      clip: fullClip,
      timeline: partialTimeline,
    });
    expect(fullCreated.ok && partialCreated.ok).toBe(true);
    if (!fullCreated.ok || !partialCreated.ok) return;

    gatedCache.request({
      assetPath: "assets/a.wav",
      clip: fullClip,
      timeline,
      namespace: "cancel-concurrent",
    });
    gatedCache.request({
      assetPath: "assets/a.wav",
      clip: fullClip,
      timeline: partialTimeline,
      namespace: "cancel-concurrent",
    });

    await vi.waitFor(() => {
      expect(networkFetchCount).toBe(1);
    });
    gatedCache.cancel(partialCreated.requestKey);
    resolveFetch?.(new Response(wav.slice(0), { status: 200 }));

    await waitForRequestStatus(gatedCache, fullCreated.requestKey, (s) => s.state === "ready");
    await waitForRequestStatus(gatedCache, partialCreated.requestKey, (s) => s.state === "idle");
    await vi.waitFor(() => {
      expect(detachingDecode).toHaveBeenCalledTimes(1);
    });

    expect(networkFetchCount).toBe(1);
    expect(detachingDecode).toHaveBeenCalledTimes(1);
    expect(decodeBuffers).toHaveLength(1);
    expect(decodeBuffers[0]!.byteLength).toBe(0);
    expect(gatedCache.getStatus(fullCreated.requestKey).state).toBe("ready");
    expect(gatedCache.getStatus(partialCreated.requestKey).state).toBe("idle");
  });

  it("uses distinct cache ids for different mapped ranges", () => {
    const full = createAudioAnalysisRequestKey({
      namespace: "ns-1",
      assetPath: "assets/a.wav",
      clip: { clipId: "c1", startBeat: 0, durationBeats: 8, sourceOffsetBeats: 0 },
      timeline: { tempoBpm: 120, beatsPerBar: 4 },
    });
    const partial = createAudioAnalysisRequestKey({
      namespace: "ns-1",
      assetPath: "assets/a.wav",
      clip: { clipId: "c1", startBeat: 0, durationBeats: 8, sourceOffsetBeats: 0 },
      timeline: { tempoBpm: 120, beatsPerBar: 4, barRange: { startBar: 0, endBar: 1 } },
    });
    expect(full.ok && partial.ok).toBe(true);
    if (!full.ok || !partial.ok) return;
    expect(full.requestKey.mappedRange.endSeconds).not.toBe(
      partial.requestKey.mappedRange.endSeconds,
    );
  });

  it("clears on namespace switch", () => {
    cache.setNamespace("ns-2", { clear: true });
    expect(cache.size()).toBe(0);
  });

  it("does not reuse ready entries from a previous algorithm version", () => {
    const created = createAudioAnalysisRequestKey({
      namespace: "ns-1",
      assetPath: "assets/a.wav",
      clip,
      timeline,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const requestKey = created.requestKey;
    const fingerprint = fallbackFingerprint(new Uint8Array([9, 9, 9]));
    (cache as unknown as { fingerprintByAsset: Map<string, string> }).fingerprintByAsset.set(
      `${requestKey.namespace}\0${requestKey.assetPath}`,
      fingerprint,
    );

    const staleEntry = {
      key: {
        namespace: requestKey.namespace,
        fingerprint,
        startSample: 0,
        endSample: SAMPLE_RATE * 2,
        algorithmVersion: 1,
      },
      result: {
        algorithmVersion: 1,
        sourceRange: requestKey.mappedRange,
        analyzedCoverage: {
          requestedDurationSeconds: requestKey.mappedRange.durationSeconds,
          analyzedDurationSeconds: requestKey.mappedRange.durationSeconds,
          method: "full" as const,
        },
        channels: 1,
        sampleRate: SAMPLE_RATE,
        analyzedSampleRate: 22_050,
        peakDbfs: { kind: "measured" as const, value: -6, unit: "dBFS" },
        rmsDbfs: { kind: "measured" as const, value: -12, unit: "dBFS" },
        loudnessDb: {
          kind: "estimated" as const,
          value: -8,
          unit: "dB",
          confidence: 0.4,
          method: "rms-offset",
        },
        silenceRatio: { kind: "measured" as const, value: 0.05, unit: "ratio" },
        transientCount: { kind: "measured" as const, value: 1, unit: "count" },
        transientDensityPerSecond: {
          kind: "measured" as const,
          value: 1,
          unit: "transients/s",
        },
        bpm: { kind: "unknown" as const, reason: "test" },
        key: { kind: "unknown" as const, reason: "test" },
        spectralCentroidHz: { kind: "measured" as const, value: 1200, unit: "Hz" },
        brightness: { kind: "unknown" as const, reason: "test" },
        waveformLandmarks: [],
        sectionBoundaries: [],
        vocalPresence: { kind: "unknown" as const, reason: "test" },
      },
    };
    const staleResultId = buildResultCacheId(staleEntry.key);
    (cache as unknown as { states: Map<string, unknown> }).states.set(staleResultId, {
      kind: "ready",
      entry: staleEntry,
    });

    expect(cache.findReadyEntryForRequest(requestKey)).toBeNull();
    expect(cache.getStatus(requestKey).state).toBe("idle");
  });

  it("rejects analysis when asset bytes exceed the shared import cap", async () => {
    const oversizedFetch = vi.fn(async () =>
      new Response(new ArrayBuffer(MAX_IMPORT_FILE_BYTES + 1), { status: 200 }),
    ) as typeof fetch;
    const oversizedCache = new AudioAnalysisCache({
      fetchImpl: oversizedFetch,
      decodeAudioData: makeDecode(),
      scheduleIdle: (cb) => cb(),
    });
    oversizedCache.setNamespace("oversized", { clear: true });

    const { requestKey } = oversizedCache.request({
      assetPath: "assets/a.wav",
      clip,
      timeline,
      namespace: "oversized",
    });
    expect(requestKey).not.toBeNull();
    const status = await waitForRequestStatus(
      oversizedCache,
      requestKey!,
      (current) => current.state === "error",
    );
    expect(status.state).toBe("error");
    if (status.state === "error") {
      expect(status.error).toContain("analysis limit");
    }
  });

  it("notifies idle listeners after clear-all captures request keys", async () => {
    const { requestKey } = cache.request({
      assetPath: "assets/a.wav",
      clip,
      timeline,
      namespace: "ns-1",
    });
    expect(requestKey).not.toBeNull();

    const listener = vi.fn();
    cache.subscribe(listener);
    cache.clear();

    expect(listener).toHaveBeenCalledWith(requestKey, { state: "idle" });
  });

  it("returns validation errors without creating fallback request keys", () => {
    const offsetClip = { ...clip, startBeat: 4, durationBeats: 8 };
    const invalid = cache.request({
      assetPath: "assets/a.wav",
      clip: offsetClip,
      timeline: { tempoBpm: 120, beatsPerBar: 4, barRange: { startBar: 0, endBar: 2 } },
      namespace: "ns-1",
    });
    expect(invalid.requestKey).toBeNull();
    expect(invalid.status.state).toBe("error");
    if (invalid.status.state === "error") {
      expect(invalid.status.error).toContain("bar range");
    }
  });

  it("caps analyzed coverage for long ranges", () => {
    const coverage = buildAnalyzedCoverage(MAX_ANALYSIS_DURATION_SECONDS + 30);
    expect(coverage.coverage.method).toBe("head-window");
  });

  it("builds fingerprint-based result cache ids", () => {
    const fp = fallbackFingerprint(new Uint8Array([1, 2, 3]));
    const id = buildResultCacheId({
      namespace: "ns",
      fingerprint: fp,
      startSample: 0,
      endSample: 48000,
      algorithmVersion: 2,
    });
    expect(id).toContain(fp);
  });

  /**
   * Exact-key cancellation: aborting one pending range must not cancel a different
   * mapped range on the same clip/asset.
   */
  it("cancels only the exact request key and leaves other ranges active", async () => {
    const fullClip = { ...clip, durationBeats: 8 };
    const partialTimeline = { ...timeline, barRange: { startBar: 0, endBar: 1 } };

    const fullCreated = createAudioAnalysisRequestKey({
      namespace: "ns-1",
      assetPath: "assets/a.wav",
      clip: fullClip,
      timeline,
    });
    const partialCreated = createAudioAnalysisRequestKey({
      namespace: "ns-1",
      assetPath: "assets/a.wav",
      clip: fullClip,
      timeline: partialTimeline,
    });
    expect(fullCreated.ok && partialCreated.ok).toBe(true);
    if (!fullCreated.ok || !partialCreated.ok) return;

    cache.request({
      assetPath: "assets/a.wav",
      clip: fullClip,
      timeline: partialTimeline,
      namespace: "ns-1",
    });
    cache.request({
      assetPath: "assets/a.wav",
      clip: fullClip,
      timeline,
      namespace: "ns-1",
    });

    cache.cancel(partialCreated.requestKey);
    expect(cache.getStatus(partialCreated.requestKey).state).toBe("idle");

    await waitForRequestStatus(cache, fullCreated.requestKey, (s) => s.state === "ready");
    expect(cache.getStatus(fullCreated.requestKey).state).toBe("ready");
  });

  it("isolates listener throws so other listeners and load completion proceed", async () => {
    const badListener = vi.fn(() => {
      throw new Error("listener boom");
    });
    const goodListener = vi.fn();

    cache.subscribe(badListener);
    cache.subscribe(goodListener);

    const created = createAudioAnalysisRequestKey({
      namespace: "ns-1",
      assetPath: "assets/a.wav",
      clip,
      timeline,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    cache.request({ assetPath: "assets/a.wav", clip, timeline, namespace: "ns-1" });
    await waitForRequestStatus(cache, created.requestKey, (status) => status.state === "ready");

    expect(goodListener).toHaveBeenCalled();
    expect(cache.getStatus(created.requestKey).state).toBe("ready");
  });

  it("clears namespace state so stale in-flight completions cannot repopulate results", async () => {
    let resolveFetch: ((response: Response) => void) | undefined;
    const fetchGate = new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    });
    let resolveBytesRead: (() => void) | undefined;
    const bytesRead = new Promise<void>((resolve) => {
      resolveBytesRead = resolve;
    });
    const gatedFetch = vi.fn(async () => {
      const response = await fetchGate;
      const readBody = response.arrayBuffer.bind(response);
      response.arrayBuffer = async () => {
        try {
          return await readBody();
        } finally {
          resolveBytesRead?.();
        }
      };
      return response;
    }) as typeof fetch;
    const gatedCache = new AudioAnalysisCache({
      fetchImpl: gatedFetch,
      decodeAudioData: makeDecode(),
      scheduleIdle: (cb) => cb(),
    });
    gatedCache.setNamespace("gate", { clear: true });

    const { requestKey } = gatedCache.request({
      assetPath: "assets/a.wav",
      clip,
      timeline,
      namespace: "gate",
    });
    expect(requestKey).not.toBeNull();

    gatedCache.clear();
    resolveFetch?.(new Response(encodeWavMono(new Float32Array(SAMPLE_RATE).fill(0.2)), { status: 200 }));
    await bytesRead;
    await drainQueuedWork();

    expect(gatedCache.getStatus(requestKey!).state).toBe("idle");
    expect(gatedCache.size()).toBe(0);
  });

  it("sanitizes malformed decode errors and supports retry", async () => {
    let failDecode = true;
    const badFetch = vi.fn(async () =>
      new Response(encodeWavMono(new Float32Array(SAMPLE_RATE).fill(0.2)), { status: 200 }),
    ) as typeof fetch;

    const decodeCache = new AudioAnalysisCache({
      fetchImpl: badFetch,
      decodeAudioData: async (arrayBuffer) => {
        if (failDecode) {
          failDecode = false;
          throw new Error("EncodingError: Unable to decode audio data");
        }
        return makeDecode()(arrayBuffer);
      },
      scheduleIdle: (cb) => cb(),
    });
    decodeCache.setNamespace("decode", { clear: true });

    const { requestKey } = decodeCache.request({
      assetPath: "assets/a.wav",
      clip,
      timeline,
      namespace: "decode",
    });
    expect(requestKey).not.toBeNull();
    const failed = await waitForRequestStatus(
      decodeCache,
      requestKey!,
      (status) => status.state === "error",
    );
    expect(failed.state).toBe("error");
    if (failed.state === "error") {
      expect(failed.error).toBe(
        "Audio could not be decoded. The file may be corrupt or unsupported.",
      );
    }

    const retried = decodeCache.retry(requestKey!);
    expect(retried.state === "decoding" || retried.state === "ready").toBe(true);
    await waitForRequestStatus(decodeCache, requestKey!, (status) => status.state === "ready");
    expect(decodeCache.getStatus(requestKey!).state).toBe("ready");
  });

  it("evicts oldest ready result and invalidates pending aliases", async () => {
    const mono = new Float32Array(SAMPLE_RATE).fill(0.2);
    const wav = encodeWavMono(mono);
    const wavMap = new Map([
      ["assets/a.wav", wav],
      ["assets/b.wav", encodeWavMono(new Float32Array(SAMPLE_RATE).fill(0.3))],
    ]);
    let localFetchCount = 0;
    const multiFetch = vi.fn(async (_input: RequestInfo | URL) => {
      localFetchCount += 1;
      const path = String(_input).includes("assets/b.wav") ? "assets/b.wav" : "assets/a.wav";
      return new Response(wavMap.get(path)!.slice(0), { status: 200 });
    }) as typeof fetch;

    const smallCache = new AudioAnalysisCache({
      maxEntries: 1,
      fetchImpl: multiFetch,
      decodeAudioData: makeDecode(),
      scheduleIdle: (cb) => cb(),
    });
    smallCache.setNamespace("lru", { clear: true });

    const clipA = { clipId: "c-a", startBeat: 0, durationBeats: 4, sourceOffsetBeats: 0 };
    const clipB = { clipId: "c-b", startBeat: 0, durationBeats: 4, sourceOffsetBeats: 0 };

    const first = smallCache.request({
      assetPath: "assets/a.wav",
      clip: clipA,
      timeline,
      namespace: "lru",
    });
    expect(first.requestKey).not.toBeNull();
    await waitForRequestStatus(smallCache, first.requestKey!, (status) => status.state === "ready");
    expect(smallCache.getStatus(first.requestKey!).state).toBe("ready");
    expect(smallCache.size()).toBe(1);

    const listener = vi.fn();
    smallCache.subscribe(listener);

    const second = smallCache.request({
      assetPath: "assets/b.wav",
      clip: clipB,
      timeline,
      namespace: "lru",
    });
    expect(second.requestKey).not.toBeNull();
    await waitForRequestStatus(
      smallCache,
      second.requestKey!,
      (status) => status.state === "ready",
    );
    expect(smallCache.getStatus(second.requestKey!).state).toBe("ready");
    expect(smallCache.size()).toBe(1);
    expect(smallCache.getStatus(first.requestKey!).state).toBe("idle");
    expect(listener).toHaveBeenCalledWith(first.requestKey, { state: "idle" });

    const fetchesBeforeRetry = localFetchCount;
    const reloaded = smallCache.request({
      assetPath: "assets/a.wav",
      clip: clipA,
      timeline,
      namespace: "lru",
    });
    expect(reloaded.requestKey).not.toBeNull();
    await waitForRequestStatus(
      smallCache,
      reloaded.requestKey!,
      (status) => status.state === "ready",
    );
    expect(localFetchCount).toBeGreaterThan(fetchesBeforeRetry);
    expect(smallCache.getStatus(first.requestKey!).state).toBe("ready");
  });

  it("clears only the target namespace without disrupting other in-flight work", async () => {
    const mono = new Float32Array(SAMPLE_RATE).fill(0.2);
    const wav = encodeWavMono(mono);
    const gates = new Map<string, { resolve: (response: Response) => void }>();
    const gatedFetch = vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input).includes("assets/b.wav") ? "assets/b.wav" : "assets/a.wav";
      return new Promise<Response>((resolve) => {
        gates.set(path, { resolve });
      });
    }) as typeof fetch;

    const gatedCache = new AudioAnalysisCache({
      fetchImpl: gatedFetch,
      decodeAudioData: makeDecode(),
      scheduleIdle: (cb) => cb(),
    });
    gatedCache.setNamespace("ns-a", { clear: true });

    const clipA = { clipId: "c-a", startBeat: 0, durationBeats: 4, sourceOffsetBeats: 0 };
    const clipB = { clipId: "c-b", startBeat: 0, durationBeats: 4, sourceOffsetBeats: 0 };

    const requestA = gatedCache.request({
      assetPath: "assets/a.wav",
      clip: clipA,
      timeline,
      namespace: "ns-a",
    });
    const requestB = gatedCache.request({
      assetPath: "assets/b.wav",
      clip: clipB,
      timeline,
      namespace: "ns-b",
    });
    expect(requestA.requestKey).not.toBeNull();
    expect(requestB.requestKey).not.toBeNull();
    expect(gates.has("assets/a.wav")).toBe(true);
    expect(gates.has("assets/b.wav")).toBe(true);

    gatedCache.clear("ns-a");

    gates.get("assets/a.wav")?.resolve(new Response(wav.slice(0), { status: 200 }));
    gates.get("assets/b.wav")?.resolve(new Response(wav.slice(0), { status: 200 }));
    await waitForRequestStatus(
      gatedCache,
      requestB.requestKey!,
      (status) => status.state === "ready",
    );

    expect(gatedCache.getStatus(requestA.requestKey!).state).toBe("idle");
    expect(gatedCache.getStatus(requestB.requestKey!).state).toBe("ready");
    expect(gatedCache.size("ns-a")).toBe(0);
    expect(gatedCache.size("ns-b")).toBe(1);
  });
});
