import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  serializeAnalysisRequest,
  deserializeChannelDataFromWorker,
} from "./audio-analysis-worker-protocol";
import {
  analyzeAudioWithWorker,
  resetAudioAnalysisWorkerClientForTests,
} from "./audio-analysis-worker-client";
import {
  AUDIO_ANALYSIS_ALGORITHM_VERSION,
  type AudioAnalysisResult,
} from "@composer/listen/audio-analysis-schema";

const workerState = vi.hoisted(() => ({
  mode: "success" as "success" | "error" | "hang" | "wrong-id" | "malformed",
  instances: [] as MockWorker[],
  requestIds: [] as number[],
}));

class MockWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  terminate = vi.fn(() => {
    this.terminated = true;
  });
  terminated = false;

  constructor(_url: URL | string) {
    workerState.instances.push(this);
  }

  postMessage = vi.fn((payload: { id: number }) => {
    workerState.requestIds.push(payload.id);
    queueMicrotask(() => {
      if (this.terminated) return;
      if (workerState.mode === "hang") return;
      if (workerState.mode === "error") {
        this.onerror?.(new Event("error"));
        return;
      }
      if (workerState.mode === "wrong-id") {
        this.onmessage?.({
          data: { id: payload.id + 99, ok: true, result: minimalAnalysisResult() },
        } as MessageEvent);
        return;
      }
      if (workerState.mode === "malformed") {
        this.onmessage?.({
          data: {
            id: payload.id,
            ok: true,
            result: { ...minimalAnalysisResult(), peakDbfs: { kind: "broken" } },
          },
        } as MessageEvent);
        return;
      }
      this.onmessage?.({
        data: { id: payload.id, ok: true, result: minimalAnalysisResult() },
      } as MessageEvent);
    });
  });
}

function minimalAnalysisResult(): AudioAnalysisResult {
  return {
    algorithmVersion: AUDIO_ANALYSIS_ALGORITHM_VERSION,
    sourceRange: { startSeconds: 0, endSeconds: 0.08, durationSeconds: 0.08 },
    analyzedCoverage: {
      requestedDurationSeconds: 0.08,
      analyzedDurationSeconds: 0.08,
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
      confidence: 0.4,
      method: "rms-offset",
    },
    silenceRatio: { kind: "measured", value: 0.05, unit: "ratio" },
    transientCount: { kind: "measured", value: 2, unit: "count" },
    transientDensityPerSecond: { kind: "measured", value: 25, unit: "transients/s" },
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

const fallbackSpy = vi.hoisted(() => vi.fn(async () => minimalAnalysisResult()));

vi.mock("@composer/listen/audio-dsp", () => ({
  runAudioDspAnalysis: fallbackSpy,
}));

const baseOptions = {
  sourceRange: { startSeconds: 0, endSeconds: 0.08, durationSeconds: 0.08 },
  analyzedCoverage: {
    requestedDurationSeconds: 0.08,
    analyzedDurationSeconds: 0.08,
    method: "full" as const,
  },
  channelCount: 1,
  landmarkOffsetSeconds: 0,
};

describe("audio-analysis-worker-protocol", () => {
  it("round-trips channel buffers for worker transfer", () => {
    const channel = new Float32Array([0, 0.5, -0.25]);
    const { request } = serializeAnalysisRequest(
      1,
      [channel],
      48_000,
      { startSeconds: 0, endSeconds: 1, durationSeconds: 1 },
      {
        requestedDurationSeconds: 1,
        analyzedDurationSeconds: 1,
        method: "full",
      },
      1,
      0,
    );
    const restored = deserializeChannelDataFromWorker(request);
    expect(Array.from(restored[0]!)).toEqual([0, 0.5, -0.25]);
  });
});

describe("analyzeAudioWithWorker", () => {
  beforeEach(() => {
    workerState.mode = "success";
    workerState.instances.length = 0;
    workerState.requestIds.length = 0;
    fallbackSpy.mockClear();
    resetAudioAnalysisWorkerClientForTests();
    vi.stubGlobal("Worker", MockWorker);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("runs main-thread analysis when worker unavailable", async () => {
    vi.unstubAllGlobals();
    const mono = new Float32Array(4096).fill(0.25);
    const result = await analyzeAudioWithWorker([mono], 48_000, {
      ...baseOptions,
      shouldAbort: () => false,
    });
    expect(result.peakDbfs.kind).toBe("measured");
    expect(fallbackSpy).toHaveBeenCalledTimes(1);
  });

  it("honours abort before analysis", async () => {
    const mono = new Float32Array(1024).fill(0.1);
    const controller = new AbortController();
    controller.abort();
    await expect(
      analyzeAudioWithWorker([mono], 48_000, {
        ...baseOptions,
        signal: controller.signal,
      }),
    ).rejects.toThrow(/aborted/i);
    expect(fallbackSpy).not.toHaveBeenCalled();
  });

  it("cancels a hanging worker without main-thread fallback", async () => {
    workerState.mode = "hang";
    const mono = new Float32Array(1024).fill(0.1);
    const controller = new AbortController();
    const pending = analyzeAudioWithWorker([mono], 48_000, {
      ...baseOptions,
      signal: controller.signal,
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    controller.abort();
    await expect(pending).rejects.toThrow(/aborted/i);
    expect(fallbackSpy).not.toHaveBeenCalled();
    expect(workerState.instances[0]?.terminate).toHaveBeenCalled();
  });

  it("falls back exactly once on worker crash and later requests create a worker", async () => {
    workerState.mode = "error";
    const mono = new Float32Array(1024).fill(0.1);
    const first = await analyzeAudioWithWorker([mono], 48_000, baseOptions);
    expect(first.peakDbfs.kind).toBe("measured");
    expect(fallbackSpy).toHaveBeenCalledTimes(1);
    expect(workerState.instances).toHaveLength(1);

    workerState.mode = "success";
    fallbackSpy.mockClear();
    const second = await analyzeAudioWithWorker([mono], 48_000, baseOptions);
    expect(second.peakDbfs.kind).toBe("measured");
    expect(fallbackSpy).not.toHaveBeenCalled();
    expect(workerState.instances).toHaveLength(2);
  });

  it("ignores wrong request id without settling until abort cleanup", async () => {
    workerState.mode = "wrong-id";
    const mono = new Float32Array(1024).fill(0.1);
    const controller = new AbortController();
    const pending = analyzeAudioWithWorker([mono], 48_000, {
      ...baseOptions,
      signal: controller.signal,
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    controller.abort();
    await expect(pending).rejects.toThrow(/aborted/i);
    expect(fallbackSpy).not.toHaveBeenCalled();
  });

  it("rejects malformed worker results without fallback", async () => {
    workerState.mode = "malformed";
    const mono = new Float32Array(1024).fill(0.1);
    await expect(analyzeAudioWithWorker([mono], 48_000, baseOptions)).rejects.toThrow();
    expect(fallbackSpy).not.toHaveBeenCalled();
  });
});

function resetWaveAnalysisWorkerClientForTests(): void {
  resetAudioAnalysisWorkerClientForTests();
}

export { resetWaveAnalysisWorkerClientForTests };
