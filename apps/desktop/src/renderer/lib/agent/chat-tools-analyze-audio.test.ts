import { barBeats } from "@composer/song/time-signature";
import { CHORD_SAMPLE_RATE, major, minor, renderChords } from "@composer/desktop/test/render-chords";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  compactAnalysisForAgent,
  runAnalyzeAudioTool,
} from "./chat-tools-analyze-audio";
import {
  createEmptyAudioTrack,
  createInitialStore,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
} from "@composer/song";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import {
  AudioAnalysisCache,
  createAudioAnalysisRequestKey,
} from "@/lib/audio/audio-analysis-cache";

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

function projectWithAudioClip(options?: {
  startBeat?: number;
  durationBeats?: number;
  barRange?: { startBar: number; endBar: number } | null;
}) {
  const track = createEmptyAudioTrack("Audio");
  const clip = {
    id: "clip-audio",
    trackId: track.id,
    name: "Audio",
    startBeat: options?.startBeat ?? 0,
    durationBeats: options?.durationBeats ?? 16,
    assetPath: "assets/test.wav",
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
  };
  return createInitialStore({
    ...DEMO_PROJECT,
    selection: {
      ...DEMO_PROJECT.selection,
      clipIds: [clip.id],
      barRange: options?.barRange ?? { startBar: 0, endBar: 2 },
    },
    tracks: [...DEMO_PROJECT.tracks, { ...track, clips: [clip] }],
  });
}

describe("compactAnalysisForAgent", () => {
  it("omits forbidden fields and stays compact", () => {
    const payload = compactAnalysisForAgent(
      {
        algorithmVersion: 2,
        sourceRange: { startSeconds: 0, endSeconds: 1, durationSeconds: 1 },
        analyzedCoverage: {
          requestedDurationSeconds: 1,
          analyzedDurationSeconds: 1,
          method: "full",
        },
        channels: 1,
        sampleRate: 48_000,
        analyzedSampleRate: 22_050,
        peakDbfs: { kind: "measured", value: -6, unit: "dBFS" },
        rmsDbfs: { kind: "measured", value: -12, unit: "dBFS" },
        loudnessDb: {
          kind: "estimated",
          value: -8,
          unit: "dB",
          confidence: 0.5,
          method: "rms-offset",
        },
        silenceRatio: { kind: "measured", value: 0.1, unit: "ratio" },
        transientCount: { kind: "measured", value: 4, unit: "count" },
        transientDensityPerSecond: {
          kind: "measured",
          value: 4,
          unit: "transients/s",
        },
        bpm: { kind: "unknown", reason: "silent" },
        key: { kind: "unknown", reason: "silent" },
        chords: { kind: "unknown", reason: "test" },
        spectralCentroidHz: { kind: "measured", value: 1200, unit: "Hz" },
        brightness: {
          kind: "estimated",
          descriptor: "balanced",
          confidence: 0.4,
          method: "spectral-centroid-bands",
        },
        waveformLandmarks: [
          { timeSeconds: 0.25, kind: "onset", strength: 0.8 },
        ],
        sectionBoundaries: [{ timeSeconds: 0.75, confidence: 0.6 }],
        vocalPresence: { kind: "unknown", reason: "no timestamps" },
      },
      {
        clipName: "Layer",
        wordTimestampSummary: { wordCount: 3, spanStartMs: 0, spanEndMs: 500 },
      },
    );
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toMatch(/assetPath|\/Users\/|apiKey|fingerprint|cacheId|\bsamples\b/i);
    expect(payload.wordTimestamps).toEqual({
      wordCount: 3,
      spanStartMs: 0,
      spanEndMs: 500,
    });
    expect(
      (payload.analysis as Record<string, unknown>).waveformLandmarks,
    ).toEqual([{ timeSeconds: 0.25, kind: "onset", strength: 0.8 }]);
    expect(
      (payload.analysis as Record<string, unknown>).sectionBoundaries,
    ).toEqual([{ timeSeconds: 0.75, confidence: 0.6 }]);
  });

  it("rejects windows-style paths and backslashes in compact payloads", () => {
    expect(() =>
      compactAnalysisForAgent(
        {
          algorithmVersion: 2,
          sourceRange: { startSeconds: 0, endSeconds: 1, durationSeconds: 1 },
          analyzedCoverage: {
            requestedDurationSeconds: 1,
            analyzedDurationSeconds: 1,
            method: "full",
          },
          channels: 1,
          sampleRate: 48_000,
          analyzedSampleRate: 22_050,
          peakDbfs: { kind: "measured", value: -6, unit: "dBFS" },
          rmsDbfs: { kind: "measured", value: -12, unit: "dBFS" },
          loudnessDb: {
            kind: "estimated",
            value: -8,
            unit: "dB",
            confidence: 0.5,
            method: "C:\\Users\\secret\\rms-offset",
          },
          silenceRatio: { kind: "measured", value: 0.1, unit: "ratio" },
          transientCount: { kind: "measured", value: 4, unit: "count" },
          transientDensityPerSecond: {
            kind: "measured",
            value: 4,
            unit: "transients/s",
          },
          bpm: { kind: "unknown", reason: "silent" },
          key: { kind: "unknown", reason: "silent" },
          chords: { kind: "unknown", reason: "test" },
          spectralCentroidHz: { kind: "measured", value: 1200, unit: "Hz" },
          brightness: { kind: "unknown", reason: "silent" },
          waveformLandmarks: [],
          sectionBoundaries: [],
          vocalPresence: { kind: "unknown", reason: "no timestamps" },
        },
        { clipName: "Layer" },
      ),
    ).toThrow(/forbidden fields/i);
  });
});

describe("runAnalyzeAudioTool", () => {
  let cache: AudioAnalysisCache;

  beforeEach(() => {
    const wav = encodeWavMono(new Float32Array(SAMPLE_RATE * 4).fill(0.2));
    cache = new AudioAnalysisCache({
      fetchImpl: vi.fn(async () => new Response(wav.slice(0), { status: 200 })) as typeof fetch,
      decodeAudioData: makeDecode(),
      scheduleIdle: (cb) => cb(),
    });
    cache.setNamespace("agent-tool", { clear: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("requires a single selected audio clip", async () => {
    const store = createInitialStore();
    const deps: ChatToolDeps = {
      getStore: () => store,
      dispatch: () => undefined,
      getProjectGeneration: () => 1,
    };
    const result = await runAnalyzeAudioTool({}, deps, cache);
    expect(result.ok).toBe(false);
  });

  it("tells the assistant the chords in each bar, as the user counts them", async () => {
    // Two seconds a bar at 120 BPM: C, then Am with G from its third beat.
    const chords = [major(60), major(60), minor(57), major(55)];
    const wav = encodeWavMono(
      renderChords(chords.map((notes) => [notes[0]! - 24, ...notes])),
      CHORD_SAMPLE_RATE,
    );
    cache = new AudioAnalysisCache({
      fetchImpl: vi.fn(async () => new Response(wav.slice(0), { status: 200 })) as typeof fetch,
      decodeAudioData: makeDecode(),
      scheduleIdle: (cb) => cb(),
    });
    const store = projectWithAudioClip({
      startBeat: 8,
      durationBeats: 8,
      barRange: { startBar: 2, endBar: 4 },
    });
    const project = { ...store.committed, tempo: 120 };
    const result = await runAnalyzeAudioTool(
      {},
      {
        getStore: () => ({ ...store, committed: project }),
        dispatch: () => undefined,
        getProjectGeneration: () => 1,
      },
      cache,
    );
    expect(result).toMatchObject({
      ok: true,
      analysis: {
        chords: [
          { bar: 3, chords: expect.stringMatching(/^C \(0\.\d\d\)$/) },
          { bar: 4, chords: expect.stringMatching(/^Am \(0\.\d\d\), G from beat 3 \(0\.\d\d\)$/) },
        ],
      },
    });
  });

  it("cancels when selection bar range changes after analysis for implicit range", async () => {
    let store = projectWithAudioClip({ barRange: { startBar: 0, endBar: 2 } });
    let resolveFetch: ((response: Response) => void) | undefined;
    const fetchGate = new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    });
    cache = new AudioAnalysisCache({
      fetchImpl: vi.fn(async () => fetchGate) as typeof fetch,
      decodeAudioData: makeDecode(),
      scheduleIdle: (cb) => cb(),
    });
    cache.setNamespace("agent-stale", { clear: true });

    const deps: ChatToolDeps = {
      getStore: () => store,
      dispatch: () => undefined,
      getProjectGeneration: () => 1,
    };

    const toolPromise = runAnalyzeAudioTool({}, deps, cache);
    await new Promise((resolve) => setTimeout(resolve, 10));
    store = projectWithAudioClip({ barRange: { startBar: 0, endBar: 4 } });
    resolveFetch?.(new Response(encodeWavMono(new Float32Array(SAMPLE_RATE * 4).fill(0.2)), { status: 200 }));
    const result = await toolPromise;

    expect(result.status).toBe("cancelled");
    expect(result.reason).toContain("analysis range changed");
  });

  it("keeps explicit barRange stable when project selection changes", async () => {
    let store = projectWithAudioClip({ barRange: { startBar: 0, endBar: 4 } });
    cache = new AudioAnalysisCache({
      fetchImpl: vi.fn(async () =>
        new Response(encodeWavMono(new Float32Array(SAMPLE_RATE * 4).fill(0.2)).slice(0), {
          status: 200,
        }),
      ) as typeof fetch,
      decodeAudioData: makeDecode(),
      scheduleIdle: (cb) => cb(),
    });
    cache.setNamespace("agent-explicit", { clear: true });

    const deps: ChatToolDeps = {
      getStore: () => store,
      dispatch: () => undefined,
      getProjectGeneration: () => 1,
    };

    const toolPromise = runAnalyzeAudioTool({ barRange: { startBar: 0, endBar: 2 } }, deps, cache);
    store = projectWithAudioClip({ barRange: { startBar: 2, endBar: 4 } });
    const result = await toolPromise;

    const expected = createAudioAnalysisRequestKey({
      namespace: "agent-explicit",
      assetPath: "assets/test.wav",
      clip: {
        clipId: "clip-audio",
        startBeat: 0,
        durationBeats: 16,
        sourceOffsetBeats: 0,
      },
      timeline: {
        tempoBpm: store.committed.tempo,
        beatsPerBar: barBeats(store.committed.timeSignature),
        barRange: { startBar: 0, endBar: 2 },
      },
    });
    expect(expected.ok).toBe(true);

    expect(result.ok).toBe(true);
    if (result.ok && expected.ok) {
      const analysis = result.analysis as { sourceRangeSeconds: { endSeconds: number } };
      expect(analysis.sourceRangeSeconds.endSeconds).toBe(
        expected.requestKey.mappedRange.endSeconds,
      );
    }
  });

  it("retries through the cache when analyzeAudio is called after a cached error", async () => {
    let failOnce = true;
    const wav = encodeWavMono(new Float32Array(SAMPLE_RATE * 4).fill(0.2));
    cache = new AudioAnalysisCache({
      fetchImpl: vi.fn(async () => {
        if (failOnce) {
          failOnce = false;
          return new Response(new ArrayBuffer(8), { status: 200 });
        }
        return new Response(wav.slice(0), { status: 200 });
      }) as typeof fetch,
      decodeAudioData: makeDecode(),
      scheduleIdle: (cb) => cb(),
    });
    cache.setNamespace("agent-retry", { clear: true });

    const store = projectWithAudioClip();
    const deps: ChatToolDeps = {
      getStore: () => store,
      dispatch: () => undefined,
      getProjectGeneration: () => 1,
    };

    const first = await runAnalyzeAudioTool({}, deps, cache);
    expect(first.ok).toBe(false);

    const retrySpy = vi.spyOn(cache, "retry");
    const second = await runAnalyzeAudioTool({}, deps, cache);
    expect(retrySpy).toHaveBeenCalled();
    expect(second.ok).toBe(true);
  });
});
