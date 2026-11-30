import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WaveformPeaksWorkerResponse } from "./waveform-peaks-worker-protocol";
import * as waveformPeaks from "./waveform-peaks";

const workerHarness = vi.hoisted(() => {
  type HarnessWorker = {
    onmessage: ((event: MessageEvent<WaveformPeaksWorkerResponse>) => void) | null;
    onerror: ((event: ErrorEvent) => void) | null;
    postMessage: ReturnType<typeof vi.fn>;
    terminate: ReturnType<typeof vi.fn>;
  };

  const instances: HarnessWorker[] = [];

  function MockWorker(this: HarnessWorker) {
    this.onmessage = null;
    this.onerror = null;
    this.postMessage = vi.fn();
    this.terminate = vi.fn();
    instances.push(this);
  }

  return { instances, MockWorker };
});

vi.stubGlobal("Worker", workerHarness.MockWorker);

import {
  generateWaveformPeaksWithWorker,
  isWaveformPeaksWorkerAvailable,
  resetWaveformPeaksWorkerClientForTests,
} from "./waveform-peaks-worker-client";

const SAMPLE_RATE = 48_000;

function shortChannel(): Float32Array[] {
  return [new Float32Array([0, 0.5, -0.25, 0.75])];
}

function successResponse(
  id: number,
  peaks = new Float32Array([0, 0.5, -0.25, 0.75]),
): WaveformPeaksWorkerResponse {
  return {
    id,
    ok: true,
    sampleRate: SAMPLE_RATE,
    durationSeconds: peaks.length / 2 / SAMPLE_RATE,
    channelCount: 1,
    levels: [
      {
        samplesPerPeak: 2,
        peaksBuffer: peaks.buffer,
      },
    ],
  };
}

async function drainQueue() {
  await Promise.resolve();
  await Promise.resolve();
}

describe("waveform-peaks-worker-client", () => {
  beforeEach(() => {
    resetWaveformPeaksWorkerClientForTests();
    workerHarness.instances.length = 0;
    vi.stubGlobal("Worker", workerHarness.MockWorker);
  });

  afterEach(() => {
    resetWaveformPeaksWorkerClientForTests();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reports worker availability when Worker constructs", () => {
    expect(isWaveformPeaksWorkerAvailable()).toBe(true);
    expect(workerHarness.instances).toHaveLength(1);
  });

  it("falls back to generateWaveformPeaksAsync when Worker is undefined", async () => {
    vi.stubGlobal("Worker", undefined);
    resetWaveformPeaksWorkerClientForTests();

    const asyncSpy = vi.spyOn(waveformPeaks, "generateWaveformPeaksAsync");

    const peaks = await generateWaveformPeaksWithWorker(shortChannel(), SAMPLE_RATE);

    expect(asyncSpy).toHaveBeenCalledWith(shortChannel(), SAMPLE_RATE, undefined);
    expect(peaks.sampleRate).toBe(SAMPLE_RATE);
    expect(peaks.levels.length).toBeGreaterThan(0);
    expect(isWaveformPeaksWorkerAvailable()).toBe(false);
  });

  it("posts to the worker and resolves peaks from a successful response", async () => {
    const promise = generateWaveformPeaksWithWorker(shortChannel(), SAMPLE_RATE);
    await drainQueue();

    const worker = workerHarness.instances[0]!;
    expect(worker.postMessage).toHaveBeenCalledTimes(1);
    const request = worker.postMessage.mock.calls[0]![0] as { id: number };

    const peakSamples = new Float32Array([0.1, 0.9, -0.4, 0.6]);
    worker.onmessage?.({
      data: successResponse(request.id, peakSamples),
    } as MessageEvent<WaveformPeaksWorkerResponse>);

    const peaks = await promise;
    expect(peaks.sampleRate).toBe(SAMPLE_RATE);
    expect(peaks.channelCount).toBe(1);
    expect(Array.from(peaks.levels[0]!.peaks)).toEqual(Array.from(peakSamples));
  });

  it("rejects when the worker returns ok:false", async () => {
    const promise = generateWaveformPeaksWithWorker(shortChannel(), SAMPLE_RATE);
    await drainQueue();

    const worker = workerHarness.instances[0]!;
    const request = worker.postMessage.mock.calls[0]![0] as { id: number };

    worker.onmessage?.({
      data: { id: request.id, ok: false, error: "worker failed" },
    } as MessageEvent<WaveformPeaksWorkerResponse>);

    await expect(promise).rejects.toThrow("worker failed");
  });

  it("rejects before postMessage when shouldAbort is already true", async () => {
    const promise = generateWaveformPeaksWithWorker(shortChannel(), SAMPLE_RATE, {
      shouldAbort: () => true,
    });

    await expect(promise).rejects.toThrow("Peak generation aborted");

    const worker = workerHarness.instances[0]!;
    expect(worker.postMessage).not.toHaveBeenCalled();
  });

  it("rejects in the queue when shouldAbort becomes true before postMessage", async () => {
    let invocations = 0;
    const promise = generateWaveformPeaksWithWorker(shortChannel(), SAMPLE_RATE, {
      shouldAbort: () => {
        invocations += 1;
        return invocations >= 2;
      },
    });
    await drainQueue();

    const worker = workerHarness.instances[0]!;
    expect(worker.postMessage).not.toHaveBeenCalled();
    await expect(promise).rejects.toThrow("Peak generation aborted");
  });

  it("rejects pending requests when the worker errors", async () => {
    const promise = generateWaveformPeaksWithWorker(shortChannel(), SAMPLE_RATE);
    await drainQueue();

    const worker = workerHarness.instances[0]!;
    worker.onerror?.({ message: "worker crashed" } as ErrorEvent);

    await expect(promise).rejects.toThrow("worker crashed");
  });
});