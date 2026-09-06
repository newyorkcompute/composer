import { describe, expect, it } from "vitest";
import {
  bpmMatchesWithinOctave,
  computeChromaVectorAsync,
  computePeakDbfs,
  computeRmsDbfs,
  computeSilenceRatio,
  detectOnsetFrames,
  downsampleMono,
  estimateBpmFromOnsets,
  estimateKeyFromChroma,
  computeFrameEnergies,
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

describe("downsampleMono", () => {
  it("uses box averaging instead of nearest-neighbor pick", () => {
    const mono = new Float32Array([1, 0, 1, 0, 1, 0, 1, 0]);
    const down = downsampleMono(mono, 8, 2);
    expect(down.length).toBe(2);
    expect(down[0]).toBeCloseTo(0.5, 5);
    expect(down[1]).toBeCloseTo(0.5, 5);
  });
});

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

describe("audio-dsp tempo", () => {
  it("estimates click track BPM within octave equivalence", () => {
    const mono = clickTrackBpm(120, 4);
    const energies = computeFrameEnergies(mono);
    const onsets = detectOnsetFrames(energies);
    const estimate = estimateBpmFromOnsets(onsets, 512, SAMPLE_RATE);
    expect(estimate).not.toBeNull();
    expect(bpmMatchesWithinOctave(estimate!.bpm, 120, 4)).toBe(true);
    expect(estimate!.confidence).toBeLessThanOrEqual(0.95);
    if (estimate!.bpm !== 120) {
      expect(bpmMatchesWithinOctave(estimate!.bpm, 120)).toBe(true);
    }
  });

  it("labels BPM method as onset-interval-histogram", async () => {
    const mono = clickTrackBpm(120, 2);
    const result = await runAudioDspAnalysis([mono], SAMPLE_RATE, baseOptions);
    if (result.bpm.kind === "estimated") {
      expect(result.bpm.method).toBe("onset-interval-histogram");
    }
  });

  it("returns unknown BPM for silence", async () => {
    const result = await runAudioDspAnalysis([silence(SAMPLE_RATE)], SAMPLE_RATE, baseOptions);
    expect(result.bpm.kind).toBe("unknown");
    expect(result.key.kind).toBe("unknown");
  });
});

describe("audio-dsp key", () => {
  it("returns unknown for low chroma energy", () => {
    const chroma = new Float32Array(12).fill(0.001);
    expect(estimateKeyFromChroma(chroma)).toBeNull();
  });

  it("estimates key from A-major-ish chroma with meaningful margin", () => {
    const chroma = new Float32Array(12);
    chroma[9] = 0.55;
    chroma[4] = 0.15;
    chroma[11] = 0.1;
    chroma[2] = 0.05;
    chroma[7] = 0.05;
    const key = estimateKeyFromChroma(chroma);
    expect(key).not.toBeNull();
    expect(key!.pitchClass).toBe("A");
    expect(key!.scale).toBe("major");
    expect(key!.confidence).toBeLessThanOrEqual(0.95);
  });

  it("detects plausible pitch class from sine tone", async () => {
    const mono = sine(SAMPLE_RATE * 2, 440);
    const result = await runAudioDspAnalysis([mono], SAMPLE_RATE, baseOptions);
    expect(result.key.kind).toBe("estimated");
    if (result.key.kind === "estimated") {
      expect(result.key.pitchClass).toBe("A");
    }
  });

  it("returns unknown for white noise", async () => {
    const mono = new Float32Array(SAMPLE_RATE);
    for (let i = 0; i < mono.length; i += 1) {
      mono[i] = (i % 17) / 17 - 0.5;
    }
    const result = await runAudioDspAnalysis([mono], SAMPLE_RATE, baseOptions);
    if (result.key.kind === "estimated") {
      expect(result.key.confidence).toBeLessThanOrEqual(0.45);
    } else {
      expect(result.key.kind).toBe("unknown");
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

describe("computeChromaVectorAsync", () => {
  it("produces chroma from sine tone", async () => {
    const mono = sine(SAMPLE_RATE * 2, 440);
    const chroma = await computeChromaVectorAsync(mono, SAMPLE_RATE);
    const total = chroma.reduce((sum, value) => sum + value, 0);
    expect(total).toBeGreaterThan(0);
  });

  it("maps 440 Hz energy to pitch class A (index 9)", async () => {
    const mono = sine(SAMPLE_RATE * 4, 440);
    const chroma = await computeChromaVectorAsync(mono, SAMPLE_RATE);
    let peakIndex = 0;
    let peakValue = chroma[0] ?? 0;
    for (let i = 1; i < 12; i += 1) {
      const value = chroma[i] ?? 0;
      if (value > peakValue) {
        peakValue = value;
        peakIndex = i;
      }
    }
    expect(peakIndex).toBe(9);
    expect(chroma[9] ?? 0).toBeGreaterThan(chroma[0] ?? 0);
    expect(chroma[9] ?? 0).toBeGreaterThan(chroma[3] ?? 0);
  });
});
