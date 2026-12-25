import { describe, expect, it } from "vitest";
import { bpmMatchesWithinOctave } from "./tempo-octave";
import {
  classifyNearSilence,
  computePeakDbfs,
  computeRmsDbfs,
  computeSilenceRatio,
  runAudioDspAnalysis,
  linearToDbfs,
} from "./audio-dsp";

const SAMPLE_RATE = 48_000;

function silence(length: number): Float32Array {
  return new Float32Array(length);
}

function sine(length: number, frequency = 440, amplitude = 0.5): Float32Array {
  const samples = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    samples[i] = amplitude * Math.sin((2 * Math.PI * frequency * i) / SAMPLE_RATE);
  }
  return samples;
}

function clickTrackBpm(bpm: number, durationSeconds: number): Float32Array {
  const samples = new Float32Array(Math.floor(durationSeconds * SAMPLE_RATE));
  const interval = Math.round((60 / bpm) * SAMPLE_RATE);
  for (let i = 0; i < samples.length; i += interval) {
    samples[i] = 1;
  }
  return samples;
}

function sparseBurstClickTrack(
  bpm: number,
  durationSeconds: number,
  sampleRate = SAMPLE_RATE,
): Float32Array {
  const samples = new Float32Array(Math.floor(durationSeconds * sampleRate));
  const samplesPerBeat = (60 / bpm) * sampleRate;
  const burstLength = 512;
  for (let beat = 0; beat * samplesPerBeat < samples.length; beat += 1) {
    const index = Math.floor(beat * samplesPerBeat);
    if (index >= samples.length) break;
    for (let offset = 0; offset < burstLength && index + offset < samples.length; offset += 1) {
      const t = offset / burstLength;
      samples[index + offset] = Math.sin(t * Math.PI) * (1 - t);
    }
  }
  return samples;
}

function jitteredClickTrackBpm(
  bpm: number,
  durationSeconds: number,
  jitterSamples: number,
): Float32Array {
  const samples = new Float32Array(Math.floor(durationSeconds * SAMPLE_RATE));
  const baseInterval = (60 / bpm) * SAMPLE_RATE;
  let position = 0;
  let beat = 0;
  while (position < samples.length) {
    samples[Math.floor(position)] = 1;
    const jitter = ((beat % 3) - 1) * jitterSamples;
    position += baseInterval + jitter;
    beat += 1;
  }
  return samples;
}

const baseOptions = {
  sourceRange: { startSeconds: 0, endSeconds: 1, durationSeconds: 1 },
  analyzedCoverage: {
    requestedDurationSeconds: 1,
    analyzedDurationSeconds: 1,
    method: "full" as const,
  },
  channelCount: 1,
  sourceSampleRate: SAMPLE_RATE,
};

describe("audio-dsp levels", () => {
  it("reports very low peak for silence", () => {
    expect(computePeakDbfs(silence(1024))).toBeLessThanOrEqual(-80);
    expect(computeSilenceRatio(silence(1024))).toBe(1);
  });

  it("measures sine peak and RMS deterministically", () => {
    const mono = sine(SAMPLE_RATE, 440, 0.5);
    const peak = computePeakDbfs(mono);
    const rms = computeRmsDbfs(mono);
    expect(peak).toBeCloseTo(linearToDbfs(0.5), 1);
    expect(rms).toBeLessThan(peak);
  });
});

describe("classifyNearSilence", () => {
  it("treats true silence as near-silent", () => {
    const mono = silence(SAMPLE_RATE);
    expect(
      classifyNearSilence({
        peakDb: computePeakDbfs(mono),
        rmsDb: computeRmsDbfs(mono),
        silenceRatio: computeSilenceRatio(mono),
      }),
    ).toBe(true);
  });

  it("treats very low-level noise as near-silent", () => {
    const mono = new Float32Array(SAMPLE_RATE);
    for (let i = 0; i < mono.length; i += 17) {
      mono[i] = 0.0004;
    }
    expect(
      classifyNearSilence({
        peakDb: computePeakDbfs(mono),
        rmsDb: computeRmsDbfs(mono),
        silenceRatio: computeSilenceRatio(mono),
      }),
    ).toBe(true);
  });

  it("keeps sparse burst click tracks analyzable despite high silence ratio", () => {
    const mono = sparseBurstClickTrack(120, 8);
    const peakDb = computePeakDbfs(mono);
    const rmsDb = computeRmsDbfs(mono);
    const silenceRatio = computeSilenceRatio(mono);
    expect(silenceRatio).toBeGreaterThan(0.9);
    expect(peakDb).toBeGreaterThan(-20);
    expect(classifyNearSilence({ peakDb, rmsDb, silenceRatio })).toBe(false);
  });
});

/** A decaying burst of noise at each time, like a drum hit. */
function hitsAt(times: number[], durationSeconds: number): Float32Array {
  const samples = new Float32Array(Math.floor(durationSeconds * SAMPLE_RATE));
  let state = 1;
  for (const time of times) {
    const start = Math.floor(time * SAMPLE_RATE);
    for (let i = 0; i < 4000 && start + i < samples.length; i += 1) {
      state = (state * 16_807) % 2_147_483_647;
      samples[start + i]! += (state / 2_147_483_647 - 0.5) * Math.exp(-i / 600);
    }
  }
  return samples;
}

async function analyzeBpm(mono: Float32Array) {
  return (await runAudioDspAnalysis([mono], SAMPLE_RATE, baseOptions)).bpm;
}

describe("audio-dsp tempo", () => {
  it.each([
    ["clicks", 90, clickTrackBpm(90, 6)],
    ["clicks", 120, clickTrackBpm(120, 6)],
    ["clicks", 140, clickTrackBpm(140, 6)],
    ["bursts", 120, sparseBurstClickTrack(120, 4)],
    ["slightly uneven clicks", 120, jitteredClickTrackBpm(120, 6, 120)],
  ])("is sure of the tempo of %s at %i BPM", async (_, bpm, mono) => {
    const estimate = await analyzeBpm(mono);
    if (estimate.kind !== "estimated") throw new Error("Expected a tempo");
    expect(bpmMatchesWithinOctave(estimate.value, bpm)).toBe(true);
    expect(estimate.confidence).toBeGreaterThanOrEqual(0.75);
  });

  it("finds the beat under a dotted rhythm", async () => {
    // Hits on 1, the "and" of 2, and 4, the way many kicks and basslines go.
    const beats = [0, 1.5, 3, 4, 5.5, 7, 8, 9.5, 11, 12, 13.5, 15];
    expect(await analyzeBpm(hitsAt(beats.map((beat) => beat / 2), 8))).toMatchObject({
      kind: "estimated",
      value: 120,
    });
  });

  it("is never sure of a tempo in hits at random times", async () => {
    const times = [0.1, 0.52, 1.31, 1.45, 2.27, 2.9, 3.04, 3.77, 4.61, 4.83, 5.72, 6.15, 7.08];
    const estimate = await analyzeBpm(hitsAt(times, 8));
    expect(estimate.kind === "estimated" ? estimate.confidence : 0).toBeLessThan(0.75);
  });

  it("returns unknown BPM for silence", async () => {
    const result = await runAudioDspAnalysis([silence(SAMPLE_RATE)], SAMPLE_RATE, baseOptions);
    expect(result.bpm.kind).toBe("unknown");
    expect(result.key.kind).toBe("unknown");
  });

  it("analyzes sparse burst click tracks end-to-end", async () => {
    const mono = sparseBurstClickTrack(120, 8, 22_050);
    const result = await runAudioDspAnalysis([mono], 22_050, {
      ...baseOptions,
      sourceRange: { startSeconds: 0, endSeconds: 8, durationSeconds: 8 },
      analyzedCoverage: {
        requestedDurationSeconds: 8,
        analyzedDurationSeconds: 8,
        method: "full",
      },
    });
    expect(result.bpm.kind).toBe("estimated");
    if (result.bpm.kind === "estimated") {
      expect(bpmMatchesWithinOctave(result.bpm.value, 120)).toBe(true);
      expect(result.bpm.confidence).toBeGreaterThanOrEqual(0.75);
    }
  });
});

describe("runAudioDspAnalysis landmarks", () => {
  it("uses absolute source seconds for landmarks", async () => {
    const mono = clickTrackBpm(120, 1);
    const result = await runAudioDspAnalysis([mono], SAMPLE_RATE, {
      ...baseOptions,
      sourceRange: { startSeconds: 5, endSeconds: 6, durationSeconds: 1 },
      landmarkOffsetSeconds: 5,
    });
    if (result.waveformLandmarks.length > 0) {
      expect(result.waveformLandmarks[0]!.timeSeconds).toBeGreaterThanOrEqual(5);
    }
  });

  it("caps landmarks and section boundaries", async () => {
    const mono = new Float32Array(SAMPLE_RATE);
    for (let i = 0; i < mono.length; i += 97) {
      mono[i] = Math.random() > 0.5 ? 0.8 : -0.8;
    }
    const result = await runAudioDspAnalysis([mono], SAMPLE_RATE, baseOptions);
    expect(result.waveformLandmarks.length).toBeLessThanOrEqual(16);
    expect(result.sectionBoundaries.length).toBeLessThanOrEqual(8);
  });
});

it("looks for a voice in the whole clip, not only at its start", async () => {
  const mono = sine(SAMPLE_RATE * 4, 1_000);
  mono.fill(0, 0, SAMPLE_RATE);
  const { vocalPresence } = await runAudioDspAnalysis([mono], SAMPLE_RATE, baseOptions);
  expect(vocalPresence).toMatchObject({ kind: "estimated", present: true });
});
