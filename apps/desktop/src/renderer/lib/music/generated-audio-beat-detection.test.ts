import { afterEach, describe, expect, it, vi } from "vitest";
import type { AudioAnalysisResult } from "@composer/desktop/shared/audio-analysis-schema";
import {
  BEAT_DETECTION_HIGH_CONFIDENCE_THRESHOLD,
  BEAT_DETECTION_MIN_TRANSIENTS_FOR_STRETCH,
  UNAVAILABLE_BEAT_DETECTION_EVIDENCE,
} from "@composer/song/audio-clip-alignment";
import {
  createAudioAnalysisRequestKey,
  type AudioAnalysisCacheEntry,
  type AudioAnalysisCacheListener,
  type AudioAnalysisCacheStatus,
  type AudioAnalysisRequestKey,
} from "@/lib/audio/audio-analysis-cache";
import {
  bpmMatchesWithinOctave,
  deriveBeatDetectionEvidence,
  detectGeneratedAudioBeatEvidence,
  GENERATED_AUDIO_BEAT_DETECTION_TIMEOUT_MS,
  type GeneratedAudioBeatDetectionCache,
} from "./generated-audio-beat-detection";

function analysisResult(overrides: {
  bpm?: AudioAnalysisResult["bpm"];
  transientCount?: AudioAnalysisResult["transientCount"];
  durationSeconds?: number;
}): AudioAnalysisResult {
  const durationSeconds = overrides.durationSeconds ?? 8;
  return {
    algorithmVersion: 2,
    sourceRange: {
      startSeconds: 0,
      endSeconds: durationSeconds,
      durationSeconds,
    },
    analyzedCoverage: {
      requestedDurationSeconds: durationSeconds,
      analyzedDurationSeconds: durationSeconds,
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
    transientCount:
      overrides.transientCount ??
      ({ kind: "measured", value: 8, unit: "count" } as const),
    transientDensityPerSecond: { kind: "measured", value: 1, unit: "transients/s" },
    bpm:
      overrides.bpm ??
      ({
        kind: "estimated",
        value: 120,
        unit: "BPM",
        confidence: BEAT_DETECTION_HIGH_CONFIDENCE_THRESHOLD,
        method: "transient-bpm",
      } as const),
    key: { kind: "unknown", reason: "test" },
    chords: { kind: "unknown", reason: "test" },
    spectralCentroidHz: { kind: "measured", value: 1200, unit: "Hz" },
    brightness: { kind: "unknown", reason: "test" },
    waveformLandmarks: [],
    sectionBoundaries: [],
    vocalPresence: { kind: "unknown", reason: "test" },
  };
}

class ControllableBeatDetectionCache implements GeneratedAudioBeatDetectionCache {
  private readonly listeners = new Set<AudioAnalysisCacheListener>();
  private readonly statuses = new Map<string, AudioAnalysisCacheStatus>();
  readonly namespace = "beat-detection-test";
  readonly cancel = vi.fn((requestKey: AudioAnalysisRequestKey) => {
    this.setStatus(requestKey, { state: "idle" });
  });
  readonly retry = vi.fn((requestKey: AudioAnalysisRequestKey) => {
    this.setStatus(requestKey, { state: "decoding" });
    return this.getStatus(requestKey);
  });
  readonly request = vi.fn((_input: unknown) => ({
    status: { state: "decoding" as const },
    requestKey: null,
  }));

  getNamespace(): string {
    return this.namespace;
  }

  subscribe(listener: AudioAnalysisCacheListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getStatus(requestKey: AudioAnalysisRequestKey): AudioAnalysisCacheStatus {
    return this.statuses.get(this.pendingId(requestKey)) ?? { state: "idle" };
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

function makeReadyEntry(
  requestKey: AudioAnalysisRequestKey,
  result: AudioAnalysisResult,
): AudioAnalysisCacheEntry {
  return {
    key: {
      namespace: requestKey.namespace,
      fingerprint: "fp-test",
      startSample: 0,
      endSample: 48_000,
      algorithmVersion: 2,
    },
    result,
  };
}

describe("bpmMatchesWithinOctave", () => {
  it("matches project tempo and octave equivalents within tolerance", () => {
    expect(bpmMatchesWithinOctave(120, 120)).toBe(true);
    expect(bpmMatchesWithinOctave(60, 120)).toBe(true);
    expect(bpmMatchesWithinOctave(240, 120)).toBe(true);
  });

  it("rejects tempos outside octave tolerance", () => {
    expect(bpmMatchesWithinOctave(130, 120)).toBe(false);
    expect(bpmMatchesWithinOctave(90, 120)).toBe(false);
  });
});

describe("deriveBeatDetectionEvidence", () => {
  it("returns unavailable for unknown BPM without inventing a value", () => {
    expect(
      deriveBeatDetectionEvidence(
        analysisResult({ bpm: { kind: "unknown", reason: "insufficient transients" } }),
        120,
      ),
    ).toEqual({
      status: "unavailable",
      transientCount: 8,
      method: "local-transient-bpm",
    });
  });

  it("classifies low, medium, and high confidence from estimated BPM", () => {
    const high = deriveBeatDetectionEvidence(analysisResult({}), 120);
    expect(high.status).toBe("high");
    expect(high.estimatedBpm).toBe(120);
    expect(high.matchesProjectTempo).toBe(true);

    const medium = deriveBeatDetectionEvidence(
      analysisResult({
        bpm: {
          kind: "estimated",
          value: 120,
          unit: "BPM",
          confidence: 0.5,
          method: "transient-bpm",
        },
      }),
      120,
    );
    expect(medium.status).toBe("medium");

    const low = deriveBeatDetectionEvidence(
      analysisResult({
        bpm: {
          kind: "estimated",
          value: 120,
          unit: "BPM",
          confidence: 0.2,
          method: "transient-bpm",
        },
      }),
      120,
    );
    expect(low.status).toBe("low");
  });

  it("marks BPM octave mismatches against project tempo", () => {
    const evidence = deriveBeatDetectionEvidence(
      analysisResult({
        bpm: {
          kind: "estimated",
          value: 130,
          unit: "BPM",
          confidence: BEAT_DETECTION_HIGH_CONFIDENCE_THRESHOLD,
          method: "transient-bpm",
        },
      }),
      120,
    );
    expect(evidence.matchesProjectTempo).toBe(false);
  });

  it("downgrades high confidence when transients are too few", () => {
    const evidence = deriveBeatDetectionEvidence(
      analysisResult({
        transientCount: {
          kind: "measured",
          value: BEAT_DETECTION_MIN_TRANSIENTS_FOR_STRETCH - 1,
          unit: "count",
        },
      }),
      120,
    );
    expect(evidence.status).toBe("medium");
  });
});

describe("detectGeneratedAudioBeatEvidence", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("resolves when cache is ready before request starts", async () => {
    const cache = new ControllableBeatDetectionCache();
    const created = createAudioAnalysisRequestKey({
      namespace: cache.getNamespace(),
      assetPath: "assets/generated.mp3",
      clip: {
        clipId: "preview-1",
        startBeat: 0,
        durationBeats: 16,
        sourceOffsetBeats: 0,
      },
      timeline: { tempoBpm: 120, beatsPerBar: 4 },
    });
    if (!created.ok) throw new Error(created.message);
    cache.setStatus(created.requestKey, {
      state: "ready",
      entry: makeReadyEntry(created.requestKey, analysisResult({})),
    });

    const evidence = await detectGeneratedAudioBeatEvidence({
      assetPath: "assets/generated.mp3",
      sourceDurationBeats: 16,
      tempoBpm: 120,
      beatsPerBar: 4,
      clipId: "preview-1",
      generationAtStart: 1,
      getProjectGeneration: () => 1,
      cache,
    });

    expect(evidence.status).toBe("high");
    expect(cache.request).not.toHaveBeenCalled();
  });

  it("waits for async cache success", async () => {
    const cache = new ControllableBeatDetectionCache();
    const clipId = "preview-async";
    const evidencePromise = detectGeneratedAudioBeatEvidence({
      assetPath: "assets/generated.mp3",
      sourceDurationBeats: 16,
      tempoBpm: 120,
      beatsPerBar: 4,
      clipId,
      generationAtStart: 1,
      getProjectGeneration: () => 1,
      cache,
    });

    await vi.waitFor(() => {
      expect(cache.request).toHaveBeenCalled();
    });

    const created = createAudioAnalysisRequestKey({
      namespace: cache.getNamespace(),
      assetPath: "assets/generated.mp3",
      clip: {
        clipId,
        startBeat: 0,
        durationBeats: 16,
        sourceOffsetBeats: 0,
      },
      timeline: { tempoBpm: 120, beatsPerBar: 4 },
    });
    if (!created.ok) throw new Error(created.message);
    cache.setStatus(created.requestKey, {
      state: "ready",
      entry: makeReadyEntry(created.requestKey, analysisResult({})),
    });

    await expect(evidencePromise).resolves.toMatchObject({
      status: "high",
      estimatedBpm: 120,
    });
  });

  it("returns unavailable on timeout without cancelling the shared cache request", async () => {
    vi.useFakeTimers();
    const cache = new ControllableBeatDetectionCache();

    const evidencePromise = detectGeneratedAudioBeatEvidence({
      assetPath: "assets/generated.mp3",
      sourceDurationBeats: 16,
      tempoBpm: 120,
      beatsPerBar: 4,
      clipId: "preview-timeout",
      generationAtStart: 1,
      getProjectGeneration: () => 1,
      cache,
      timeoutMs: 50,
    });

    await vi.waitFor(() => {
      expect(cache.request).toHaveBeenCalled();
    });

    await vi.advanceTimersByTimeAsync(60);
    await expect(evidencePromise).resolves.toEqual(UNAVAILABLE_BEAT_DETECTION_EVIDENCE);
    expect(cache.cancel).not.toHaveBeenCalled();
  });

  it("returns unavailable when project generation changes before detection starts", async () => {
    const cache = new ControllableBeatDetectionCache();

    const evidence = await detectGeneratedAudioBeatEvidence({
      assetPath: "assets/generated.mp3",
      sourceDurationBeats: 16,
      tempoBpm: 120,
      beatsPerBar: 4,
      clipId: "preview-stale",
      generationAtStart: 1,
      getProjectGeneration: () => 2,
      cache,
    });

    expect(evidence).toEqual(UNAVAILABLE_BEAT_DETECTION_EVIDENCE);
    expect(cache.request).not.toHaveBeenCalled();
  });

  it("returns unavailable on cache error without throwing", async () => {
    const cache = new ControllableBeatDetectionCache();
    const clipId = "preview-error";
    const evidencePromise = detectGeneratedAudioBeatEvidence({
      assetPath: "assets/generated.mp3",
      sourceDurationBeats: 16,
      tempoBpm: 120,
      beatsPerBar: 4,
      clipId,
      generationAtStart: 1,
      getProjectGeneration: () => 1,
      cache,
    });

    await vi.waitFor(() => {
      expect(cache.request).toHaveBeenCalled();
    });

    const created = createAudioAnalysisRequestKey({
      namespace: cache.getNamespace(),
      assetPath: "assets/generated.mp3",
      clip: {
        clipId,
        startBeat: 0,
        durationBeats: 16,
        sourceOffsetBeats: 0,
      },
      timeline: { tempoBpm: 120, beatsPerBar: 4 },
    });
    if (!created.ok) throw new Error(created.message);
    cache.setStatus(created.requestKey, {
      state: "error",
      error: "Audio analysis failed.",
      canRetry: true,
    });

    await expect(evidencePromise).resolves.toEqual(UNAVAILABLE_BEAT_DETECTION_EVIDENCE);
  });

  it("exports a 5s post-generation timeout constant", () => {
    expect(GENERATED_AUDIO_BEAT_DETECTION_TIMEOUT_MS).toBe(5_000);
  });
});
