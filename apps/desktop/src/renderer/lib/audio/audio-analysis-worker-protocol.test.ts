import { describe, expect, it } from "vitest";
import {
  serializeAnalysisRequest,
  validateAnalysisWorkerRequest,
  validateWorkerResponseAgainstRequest,
} from "./audio-analysis-worker-protocol";
import {
  AUDIO_ANALYSIS_ALGORITHM_VERSION,
  type AudioAnalysisResult,
} from "@composer/desktop/shared/audio-analysis-schema";

function minimalResult(): AudioAnalysisResult {
  return {
    algorithmVersion: AUDIO_ANALYSIS_ALGORITHM_VERSION,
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
      confidence: 0.4,
      method: "rms-offset",
    },
    silenceRatio: { kind: "measured", value: 0.05, unit: "ratio" },
    transientCount: { kind: "measured", value: 2, unit: "count" },
    transientDensityPerSecond: { kind: "measured", value: 2, unit: "transients/s" },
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

describe("audio-analysis-worker-protocol validation", () => {
  it("accepts a well-formed serialized request", () => {
    const channel = new Float32Array([0, 0.5]);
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
    expect(() => validateAnalysisWorkerRequest(request)).not.toThrow();
  });

  it("rejects channelCount and buffer mismatches", () => {
    const channel = new Float32Array([0, 0.5]);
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
    expect(() =>
      validateAnalysisWorkerRequest({ ...request, channelCount: 2 }),
    ).toThrow(/channel buffer count mismatch/i);
    expect(() =>
      validateAnalysisWorkerRequest({ ...request, channelLengths: [2, 2] }),
    ).toThrow(/channel length count mismatch/i);
  });

  it("rejects invalid sample rate and source range", () => {
    const channel = new Float32Array([0, 0.5]);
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
    expect(() => validateAnalysisWorkerRequest({ ...request, sampleRate: 0 })).toThrow(
      /sample rate/i,
    );
    expect(() =>
      validateAnalysisWorkerRequest({
        ...request,
        sourceRange: { startSeconds: 2, endSeconds: 1, durationSeconds: -1 },
      }),
    ).toThrow();
  });

  it("rejects malformed worker results and wrong request ids", () => {
    const channel = new Float32Array([0, 0.5]);
    const { request } = serializeAnalysisRequest(
      7,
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

    expect(() =>
      validateWorkerResponseAgainstRequest({ id: 8, ok: true, result: minimalResult() }, request),
    ).toThrow(/id mismatch/i);

    const badResult = { ...minimalResult(), channels: 2 };
    expect(() =>
      validateWorkerResponseAgainstRequest({ id: 7, ok: true, result: badResult }, request),
    ).toThrow(/channel count mismatch/i);

    expect(() =>
      validateWorkerResponseAgainstRequest(
        { id: 7, ok: true, result: { ...minimalResult(), peakDbfs: { kind: "broken" } } as never },
        request,
      ),
    ).toThrow();
  });

  it("rejects stale algorithm versions and mismatched source metadata", () => {
    const channel = new Float32Array([0, 0.5]);
    const { request } = serializeAnalysisRequest(
      7,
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

    expect(() =>
      validateWorkerResponseAgainstRequest(
        { id: 7, ok: true, result: { ...minimalResult(), algorithmVersion: 1 } },
        request,
      ),
    ).toThrow(/algorithm version mismatch/i);

    expect(() =>
      validateWorkerResponseAgainstRequest(
        {
          id: 7,
          ok: true,
          result: {
            ...minimalResult(),
            sourceRange: { startSeconds: 0.5, endSeconds: 1.5, durationSeconds: 1 },
          },
        },
        request,
      ),
    ).toThrow(/source range mismatch/i);

    expect(() =>
      validateWorkerResponseAgainstRequest(
        {
          id: 7,
          ok: true,
          result: {
            ...minimalResult(),
            analyzedCoverage: {
              requestedDurationSeconds: 1,
              analyzedDurationSeconds: 0.5,
              method: "head-window",
            },
          },
        },
        request,
      ),
    ).toThrow(/analyzed coverage mismatch/i);
  });
});
