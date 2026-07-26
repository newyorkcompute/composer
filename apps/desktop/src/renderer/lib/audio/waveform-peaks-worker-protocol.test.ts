import { describe, expect, it } from "vitest";
import type { WaveformPeaks } from "./waveform-peaks";
import {
  deserializePeaksFromWorker,
  serializePeaksForWorker,
} from "./waveform-peaks-worker-protocol";

describe("waveform peaks worker protocol", () => {
  it("roundtrips peaks through worker serialization", () => {
    const peaks: WaveformPeaks = {
      sampleRate: 48_000,
      durationSeconds: 2.5,
      channelCount: 2,
      levels: [
        {
          samplesPerPeak: 256,
          peaks: new Float32Array([0.1, 0.9, -0.4, 0.6]),
        },
        {
          samplesPerPeak: 1024,
          peaks: new Float32Array([-1, 1]),
        },
      ],
    };

    const serialized = serializePeaksForWorker(peaks);
    expect(serialized).toHaveLength(2);
    expect(serialized[0]).toEqual({
      samplesPerPeak: 256,
      peaksBuffer: peaks.levels[0]!.peaks.buffer,
    });

    const restored = deserializePeaksFromWorker({
      id: 1,
      ok: true,
      sampleRate: peaks.sampleRate,
      durationSeconds: peaks.durationSeconds,
      channelCount: peaks.channelCount,
      levels: serialized,
    });

    expect(restored.sampleRate).toBe(peaks.sampleRate);
    expect(restored.durationSeconds).toBe(peaks.durationSeconds);
    expect(restored.channelCount).toBe(peaks.channelCount);
    expect(restored.levels).toHaveLength(2);
    expect(restored.levels[0]?.samplesPerPeak).toBe(256);
    expect(Array.from(restored.levels[0]!.peaks)).toEqual(
      Array.from(peaks.levels[0]!.peaks),
    );
    expect(Array.from(restored.levels[1]!.peaks)).toEqual(
      Array.from(peaks.levels[1]!.peaks),
    );
  });
});
