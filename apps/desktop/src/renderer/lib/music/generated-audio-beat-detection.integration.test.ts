import { describe, expect, it } from "vitest";

import {
  BEAT_DETECTION_HIGH_CONFIDENCE_THRESHOLD,
  BEAT_DETECTION_MIN_TRANSIENTS_FOR_STRETCH,
  analyzeGridDurationDrift,
  resolveDefaultAlignmentMode,
} from "@composer/song/audio-clip-alignment";
import { runAudioDspAnalysis } from "@composer/listen/audio-dsp";
import { bpmMatchesWithinOctave } from "@composer/listen/tempo-octave";
import { deriveBeatDetectionEvidence } from "./generated-audio-beat-detection";

const SAMPLE_RATE = 22_050;
const PROJECT_TEMPO = 120;

function synthesizeClickTrack(input: {
  tempoBpm: number;
  durationSeconds: number;
  sampleRate?: number;
}): Float32Array {
  const sampleRate = input.sampleRate ?? SAMPLE_RATE;
  const samples = Math.floor(input.durationSeconds * sampleRate);
  const mono = new Float32Array(samples);
  const samplesPerBeat = (60 / input.tempoBpm) * sampleRate;
  const burstLength = 512;

  for (let beat = 0; beat * samplesPerBeat < samples; beat += 1) {
    const index = Math.floor(beat * samplesPerBeat);
    if (index >= samples) break;
    for (let offset = 0; offset < burstLength && index + offset < samples; offset += 1) {
      const t = offset / burstLength;
      mono[index + offset] = Math.sin(t * Math.PI) * (1 - t);
    }
  }

  return mono;
}

async function analyzeClickTrack(tempoBpm: number, durationSeconds: number) {
  const mono = synthesizeClickTrack({ tempoBpm, durationSeconds });
  return runAudioDspAnalysis([mono], SAMPLE_RATE, {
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
    channelCount: 1,
    sourceSampleRate: SAMPLE_RATE,
  });
}

describe("generated audio beat detection integration", () => {
  it("derives high-confidence evidence from real runAudioDspAnalysis on a synthetic click track", async () => {
    const result = await analyzeClickTrack(PROJECT_TEMPO, 12);
    const evidence = deriveBeatDetectionEvidence(result, PROJECT_TEMPO);

    expect(result.bpm.kind).toBe("estimated");
    if (result.bpm.kind !== "estimated") return;

    expect(bpmMatchesWithinOctave(result.bpm.value, PROJECT_TEMPO)).toBe(true);
    expect(result.bpm.confidence).toBeGreaterThanOrEqual(BEAT_DETECTION_HIGH_CONFIDENCE_THRESHOLD);
    expect(evidence.status).toBe("high");
    expect(evidence.confidence).toBeGreaterThanOrEqual(BEAT_DETECTION_HIGH_CONFIDENCE_THRESHOLD);
    expect(evidence.estimatedBpm).toBeDefined();
    expect(bpmMatchesWithinOctave(evidence.estimatedBpm!, PROJECT_TEMPO)).toBe(true);
    expect(evidence.transientCount).toBeGreaterThanOrEqual(BEAT_DETECTION_MIN_TRANSIENTS_FOR_STRETCH);
    expect(evidence.matchesProjectTempo).toBe(true);
    expect(evidence.method).toBe("local-transient-bpm");
  });

  it("auto-stretches when real DSP confidence meets the documented threshold", async () => {
    const result = await analyzeClickTrack(PROJECT_TEMPO, 12);
    const evidence = deriveBeatDetectionEvidence(result, PROJECT_TEMPO);
    const analysis = analyzeGridDurationDrift({
      sourceDurationBeats: 20,
      requestedDurationBeats: 16,
      tempoBpm: PROJECT_TEMPO,
    });

    expect(evidence.status).toBe("high");
    expect(evidence.confidence).toBeGreaterThanOrEqual(BEAT_DETECTION_HIGH_CONFIDENCE_THRESHOLD);
    expect(evidence.matchesProjectTempo).toBe(true);
    expect(evidence.transientCount).toBeGreaterThanOrEqual(BEAT_DETECTION_MIN_TRANSIENTS_FOR_STRETCH);
    expect(resolveDefaultAlignmentMode(analysis, PROJECT_TEMPO, evidence)).toBe("stretch");
  });

  it("keeps non-auto behavior when measured BPM does not match project tempo", async () => {
    const result = await analyzeClickTrack(120, 12);
    const evidence = deriveBeatDetectionEvidence(result, 130);
    const analysis = analyzeGridDurationDrift({
      sourceDurationBeats: 20,
      requestedDurationBeats: 16,
      tempoBpm: 130,
    });

    expect(result.bpm.kind).toBe("estimated");
    expect(evidence.estimatedBpm).toBeDefined();
    expect(evidence.matchesProjectTempo).toBe(false);
    expect(resolveDefaultAlignmentMode(analysis, 130, evidence)).toBe("keep");
  });
});
