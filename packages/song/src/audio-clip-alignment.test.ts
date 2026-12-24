import { describe, expect, it } from "vitest";

import {
  ALIGNMENT_TOLERANCE_BEATS,
  ALIGNMENT_TOLERANCE_MS,
  BEAT_DETECTION_HIGH_CONFIDENCE_THRESHOLD,
  BEAT_DETECTION_MIN_TRANSIENTS_FOR_STRETCH,
  analyzeDurationDrift,
  analyzeGridDurationDrift,
  audioClipAlignmentSchema,
  beatsToDurationSeconds,
  buildAlignmentTakeDescription,
  buildAudioClipAlignment,
  buildCompactAlignmentSummary,
  listAlignmentModeChoices,
  resolveClipDurationBeatsForMode,
  resolveDefaultAlignmentMode,
  type BeatDetectionEvidence,
} from "./audio-clip-alignment";

describe("analyzeDurationDrift", () => {
  it("computes signed drift from decoded beats at generation tempo", () => {
    const analysis = analyzeDurationDrift({
      sourceDurationBeats: 8.1,
      requestedDurationBeats: 8,
      requestedDurationSeconds: 4,
      tempoBpm: 120,
    });

    expect(analysis.sourceDurationSeconds).toBe(4.05);
    expect(analysis.driftMs).toBe(50);
    expect(analysis.driftBeats).toBeCloseTo(0.1, 5);
    expect(analysis.isWithinTolerance).toBe(true);
    expect(analysis.isOverrun).toBe(true);
  });

  it("treats exact matches as within tolerance", () => {
    const analysis = analyzeDurationDrift({
      sourceDurationBeats: 16,
      requestedDurationBeats: 16,
      requestedDurationSeconds: 8,
      tempoBpm: 120,
    });

    expect(analysis.isExact).toBe(true);
    expect(analysis.driftMs).toBe(0);
    expect(analysis.driftBeats).toBe(0);
  });
});

describe("analyzeGridDurationDrift", () => {
  it("derives requested seconds from bar-grid beats, not provider ms", () => {
    const analysis = analyzeGridDurationDrift({
      sourceDurationBeats: 16,
      requestedDurationBeats: 16,
      tempoBpm: 128,
    });

    expect(analysis.requestedDurationSeconds).toBe(beatsToDurationSeconds(16, 128));
    expect(analysis.isExact).toBe(true);
    expect(analysis.driftMs).toBe(0);
  });

  it("ignores a mismatched provider duration when beats align with the grid", () => {
    const gridSeconds = beatsToDurationSeconds(16, 128);
    const providerSeconds = 30;
    const providerAnalysis = analyzeDurationDrift({
      sourceDurationBeats: 16,
      requestedDurationBeats: 16,
      requestedDurationSeconds: providerSeconds,
      tempoBpm: 128,
    });
    const gridAnalysis = analyzeGridDurationDrift({
      sourceDurationBeats: 16,
      requestedDurationBeats: 16,
      tempoBpm: 128,
    });

    expect(providerAnalysis.driftMs).toBe(Math.round((gridSeconds - providerSeconds) * 1000));
    expect(gridAnalysis.driftMs).toBe(0);
    expect(resolveDefaultAlignmentMode(providerAnalysis, 128)).toBe("keep");
    expect(resolveDefaultAlignmentMode(gridAnalysis, 128)).toBe("keep");
  });
});

describe("resolveDefaultAlignmentMode", () => {
  it("defaults exact grid matches to keep", () => {
    const exact = analyzeGridDurationDrift({
      sourceDurationBeats: 16,
      requestedDurationBeats: 16,
      tempoBpm: 120,
    });

    expect(resolveDefaultAlignmentMode(exact, 120)).toBe("keep");
  });

  it("defaults to trim or pad for small mismatches", () => {
    const overrun = analyzeDurationDrift({
      sourceDurationBeats: 8.05,
      requestedDurationBeats: 8,
      requestedDurationSeconds: 4,
      tempoBpm: 120,
    });
    const underrun = analyzeDurationDrift({
      sourceDurationBeats: 7.95,
      requestedDurationBeats: 8,
      requestedDurationSeconds: 4,
      tempoBpm: 120,
    });

    expect(resolveDefaultAlignmentMode(overrun, 120)).toBe("trim");
    expect(resolveDefaultAlignmentMode(underrun, 120)).toBe("pad");
  });

  it("defaults to keep for large mismatches", () => {
    const overrun = analyzeDurationDrift({
      sourceDurationBeats: 10,
      requestedDurationBeats: 8,
      requestedDurationSeconds: 4,
      tempoBpm: 120,
    });
    const underrun = analyzeDurationDrift({
      sourceDurationBeats: 6,
      requestedDurationBeats: 8,
      requestedDurationSeconds: 4,
      tempoBpm: 120,
    });

    expect(resolveDefaultAlignmentMode(overrun, 120)).toBe("keep");
    expect(resolveDefaultAlignmentMode(underrun, 120)).toBe("keep");
  });
});

describe("listAlignmentModeChoices", () => {
  it("offers trim, stretch, and keep for overrun without duplicates", () => {
    const analysis = analyzeDurationDrift({
      sourceDurationBeats: 10,
      requestedDurationBeats: 8,
      requestedDurationSeconds: 4,
      tempoBpm: 120,
    });

    expect(listAlignmentModeChoices(analysis, 120)).toEqual(["keep", "trim", "stretch"]);
  });

  it("offers pad, stretch, and keep for underrun without duplicates", () => {
    const analysis = analyzeDurationDrift({
      sourceDurationBeats: 6,
      requestedDurationBeats: 8,
      requestedDurationSeconds: 4,
      tempoBpm: 120,
    });

    expect(listAlignmentModeChoices(analysis, 120)).toEqual(["keep", "pad", "stretch"]);
  });

  it("returns a single keep choice for exact matches", () => {
    const analysis = analyzeDurationDrift({
      sourceDurationBeats: 8,
      requestedDurationBeats: 8,
      requestedDurationSeconds: 4,
      tempoBpm: 120,
    });

    expect(listAlignmentModeChoices(analysis, 120)).toEqual(["keep"]);
  });

  it("omits stretch when generation-time rate is outside supported bounds", () => {
    const analysis = analyzeDurationDrift({
      sourceDurationBeats: 160,
      requestedDurationBeats: 8,
      requestedDurationSeconds: 4,
      tempoBpm: 300,
    });

    expect(listAlignmentModeChoices(analysis, 300)).toEqual(["keep", "trim"]);
  });
});

describe("resolveClipDurationBeatsForMode", () => {
  it("targets requested beats for trim, pad, and stretch", () => {
    expect(resolveClipDurationBeatsForMode("trim", 10, 8)).toBe(8);
    expect(resolveClipDurationBeatsForMode("pad", 6, 8)).toBe(8);
    expect(resolveClipDurationBeatsForMode("stretch", 10, 8)).toBe(8);
  });

  it("uses decoded beats for keep", () => {
    expect(resolveClipDurationBeatsForMode("keep", 10, 8)).toBe(10);
  });
});

describe("buildAudioClipAlignment", () => {
  it("stores canonical sourceSecondsPerBeat for stretch mapping", () => {
    const analysis = analyzeDurationDrift({
      sourceDurationBeats: 9,
      requestedDurationBeats: 8,
      requestedDurationSeconds: 4,
      tempoBpm: 120,
    });
    const alignment = buildAudioClipAlignment("stretch", analysis, 120);

    expect(alignment.sourceSecondsPerBeat).toBeCloseTo(0.5625, 5);
    expect(alignment.mode).toBe("stretch");
  });
});

describe("alignment tolerance constants", () => {
  it("documents bounded ms and beat windows", () => {
    expect(ALIGNMENT_TOLERANCE_MS).toBe(50);
    expect(ALIGNMENT_TOLERANCE_BEATS).toBe(0.1);
  });
});

describe("buildAlignmentTakeDescription", () => {
  it("reports signed drift and stretch semantics", () => {
    const analysis = analyzeDurationDrift({
      sourceDurationBeats: 10,
      requestedDurationBeats: 8,
      requestedDurationSeconds: 4,
      tempoBpm: 120,
    });

    expect(buildAlignmentTakeDescription("stretch", analysis, false, false)).toContain(
      "+1000ms",
    );
    expect(buildAlignmentTakeDescription("stretch", analysis, false, false)).toContain(
      "Pitch-preserving stretch is active",
    );
  });
});

describe("buildCompactAlignmentSummary", () => {
  it("returns default mode and choice list", () => {
    const analysis = analyzeDurationDrift({
      sourceDurationBeats: 10,
      requestedDurationBeats: 8,
      requestedDurationSeconds: 4,
      tempoBpm: 120,
    });
    const choices = listAlignmentModeChoices(analysis, 120);
    const summary = buildCompactAlignmentSummary(analysis, choices, 120, true);

    expect(summary.defaultMode).toBe("keep");
    expect(summary.choiceCount).toBe(3);
    expect(summary.timelineClamped).toBe(true);
    expect(summary.beatDetection.status).toBe("unavailable");
    expect(summary.autoSelectedStretch).toBe(false);
  });
});

describe("beat-detection default policy", () => {
  const highEvidence: BeatDetectionEvidence = {
    status: "high",
    confidence: BEAT_DETECTION_HIGH_CONFIDENCE_THRESHOLD,
    estimatedBpm: 120,
    transientCount: BEAT_DETECTION_MIN_TRANSIENTS_FOR_STRETCH,
    matchesProjectTempo: true,
    method: "local-transient-bpm",
  };

  it("auto-selects stretch for large mismatches with high matching confidence", () => {
    const analysis = analyzeDurationDrift({
      sourceDurationBeats: 20,
      requestedDurationBeats: 16,
      requestedDurationSeconds: 8,
      tempoBpm: 120,
    });

    expect(resolveDefaultAlignmentMode(analysis, 120, highEvidence)).toBe("stretch");
    expect(listAlignmentModeChoices(analysis, 120, highEvidence)[0]).toBe("stretch");
  });

  it("never auto-stretches small mismatches even with high confidence", () => {
    const analysis = analyzeDurationDrift({
      sourceDurationBeats: 16.05,
      requestedDurationBeats: 16,
      requestedDurationSeconds: 8,
      tempoBpm: 120,
    });

    expect(resolveDefaultAlignmentMode(analysis, 120, highEvidence)).toBe("trim");
  });

  it("defaults large mismatches to keep for medium, low, and unavailable evidence", () => {
    const analysis = analyzeDurationDrift({
      sourceDurationBeats: 20,
      requestedDurationBeats: 16,
      requestedDurationSeconds: 8,
      tempoBpm: 120,
    });
    const medium: BeatDetectionEvidence = {
      status: "medium",
      confidence: 0.5,
      estimatedBpm: 120,
      transientCount: 8,
      matchesProjectTempo: true,
      method: "local-transient-bpm",
    };
    const low: BeatDetectionEvidence = {
      status: "low",
      confidence: 0.2,
      estimatedBpm: 120,
      transientCount: 8,
      matchesProjectTempo: true,
      method: "local-transient-bpm",
    };

    expect(resolveDefaultAlignmentMode(analysis, 120, medium)).toBe("keep");
    expect(resolveDefaultAlignmentMode(analysis, 120, low)).toBe("keep");
    expect(resolveDefaultAlignmentMode(analysis, 120, { status: "unavailable" })).toBe(
      "keep",
    );
  });

  it("does not auto-stretch when BPM does not match project tempo", () => {
    const analysis = analyzeDurationDrift({
      sourceDurationBeats: 20,
      requestedDurationBeats: 16,
      requestedDurationSeconds: 8,
      tempoBpm: 120,
    });

    expect(
      resolveDefaultAlignmentMode(analysis, 120, {
        ...highEvidence,
        matchesProjectTempo: false,
        estimatedBpm: 130,
      }),
    ).toBe("keep");
  });

  it("does not auto-stretch with too few transients", () => {
    const analysis = analyzeDurationDrift({
      sourceDurationBeats: 20,
      requestedDurationBeats: 16,
      requestedDurationSeconds: 8,
      tempoBpm: 120,
    });

    expect(
      resolveDefaultAlignmentMode(analysis, 120, {
        ...highEvidence,
        transientCount: BEAT_DETECTION_MIN_TRANSIENTS_FOR_STRETCH - 1,
      }),
    ).toBe("keep");
  });
});

describe("audioClipAlignmentSchema relational refinements", () => {
  it("rejects contradictory sourceSecondsPerBeat", () => {
    const analysis = analyzeGridDurationDrift({
      sourceDurationBeats: 20,
      requestedDurationBeats: 16,
      tempoBpm: 120,
    });
    const alignment = buildAudioClipAlignment("keep", analysis, 120);

    expect(() =>
      audioClipAlignmentSchema.parse({
        ...alignment,
        sourceSecondsPerBeat: alignment.sourceSecondsPerBeat * 1.2,
      }),
    ).toThrow(/sourceSecondsPerBeat/);
  });

  it("rejects driftMs that does not match source minus requested duration", () => {
    const analysis = analyzeGridDurationDrift({
      sourceDurationBeats: 20,
      requestedDurationBeats: 16,
      tempoBpm: 120,
    });
    const alignment = buildAudioClipAlignment("keep", analysis, 120);

    expect(() =>
      audioClipAlignmentSchema.parse({
        ...alignment,
        driftMs: alignment.driftMs + 25,
      }),
    ).toThrow(/driftMs/);
  });

  it("rejects driftBeats inconsistent with source duration at tempo", () => {
    const analysis = analyzeGridDurationDrift({
      sourceDurationBeats: 20,
      requestedDurationBeats: 16,
      tempoBpm: 120,
    });
    const alignment = buildAudioClipAlignment("keep", analysis, 120);

    expect(() =>
      audioClipAlignmentSchema.parse({
        ...alignment,
        driftBeats: alignment.driftBeats + 1,
      }),
    ).toThrow(/driftBeats/);
  });

  it("accepts keep alignment for 120s source over 1 requested beat without stretch", () => {
    const analysis = analyzeDurationDrift({
      sourceDurationBeats: 240,
      requestedDurationBeats: 1,
      requestedDurationSeconds: beatsToDurationSeconds(1, 120),
      tempoBpm: 120,
    });
    const alignment = buildAudioClipAlignment("keep", analysis, 120);

    expect(alignment.sourceSecondsPerBeat).toBeCloseTo(120, 5);
    expect(audioClipAlignmentSchema.parse(alignment)).toEqual(alignment);
    expect(listAlignmentModeChoices(analysis, 120)).not.toContain("stretch");
    expect(resolveDefaultAlignmentMode(analysis, 120)).toBe("keep");
  });

  it("accepts keep alignment for 600s source over 0.001 requested beats without stretch", () => {
    const analysis = analyzeDurationDrift({
      sourceDurationBeats: 1200,
      requestedDurationBeats: 0.001,
      requestedDurationSeconds: beatsToDurationSeconds(0.001, 120),
      tempoBpm: 120,
    });
    const alignment = buildAudioClipAlignment("keep", analysis, 120);

    expect(alignment.sourceSecondsPerBeat).toBeCloseTo(600_000, 3);
    expect(audioClipAlignmentSchema.parse(alignment)).toEqual(alignment);
    expect(listAlignmentModeChoices(analysis, 120)).not.toContain("stretch");
    expect(resolveDefaultAlignmentMode(analysis, 120)).toBe("keep");
  });
});
