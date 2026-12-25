import { describe, expect, it } from "vitest";
import { mapReferenceConditioningSelectionToSourceRangeMs } from "./music-reference-conditioning-range";
import { buildReferenceConditioningCompositionPlan } from "./music-reference-conditioning-plan";
import { toElevenLabsCompositionPlan } from "@composer/ai-music/elevenlabs-plan";

const CLIP = {
  clipId: "clip-1",
  trackId: "track-1",
  startBeat: 8,
  durationBeats: 32,
  sourceOffsetBeats: 4,
};

describe("mapReferenceConditioningSelectionToSourceRangeMs", () => {
  it("maps bar selection with source offset to absolute reference ms", () => {
    const result = mapReferenceConditioningSelectionToSourceRangeMs(CLIP, {
      tempoBpm: 120,
      beatsPerBar: 4,
      barRange: { startBar: 2, endBar: 4 },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.range.referenceRangeMs).toEqual({
        startMs: 2000,
        endMs: 6000,
      });
    }
  });

  it("rejects zero-width bar overlap", () => {
    const result = mapReferenceConditioningSelectionToSourceRangeMs(
      { ...CLIP, startBeat: 8, durationBeats: 8.02 },
      {
        tempoBpm: 120,
        beatsPerBar: 4,
        barRange: { startBar: 2, endBar: 2 },
      },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("no-overlap");
    }
  });

  it("rejects ranges longer than 30s", () => {
    const result = mapReferenceConditioningSelectionToSourceRangeMs(
      { ...CLIP, durationBeats: 128 },
      {
        tempoBpm: 120,
        beatsPerBar: 4,
        barRange: { startBar: 2, endBar: 18 },
      },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("range-too-long");
    }
  });

  it("rejects partial overlap with clip bounds", () => {
    const result = mapReferenceConditioningSelectionToSourceRangeMs(CLIP, {
      tempoBpm: 120,
      beatsPerBar: 4,
      barRange: { startBar: 1, endBar: 4 },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("partial-overlap");
    }
  });
});

describe("buildReferenceConditioningCompositionPlan", () => {
  it("serializes conditioning_ref and condition_strength without prompt-only fields", () => {
    const plan = buildReferenceConditioningCompositionPlan({
      songId: "source-song",
      referenceRangeMs: { startMs: 1000, endMs: 5000 },
      outputDurationMs: 8000,
      generation: {
        text: "[Layer] Driving drums",
        positiveStyles: ["driving"],
        negativeStyles: [],
        contextAdherence: "high",
      },
      conditionStrength: "high",
    });

    expect(plan.chunks).toHaveLength(1);
    const chunk = plan.chunks[0];
    expect(chunk.kind).toBe("generation");
    if (chunk.kind === "generation") {
      expect(chunk.conditioningRef).toEqual({
        songId: "source-song",
        rangeMs: { startMs: 1000, endMs: 5000 },
      });
      expect(chunk.conditionStrength).toBe("high");
      expect(chunk.durationMs).toBe(8000);
    }
  });

  it("maps to ElevenLabs wire format without prompt or store_for_inpainting fields", () => {
    const plan = buildReferenceConditioningCompositionPlan({
      songId: "source-song",
      referenceRangeMs: { startMs: 1000, endMs: 5000 },
      outputDurationMs: 8000,
      generation: {
        text: "[Layer] Driving drums",
        positiveStyles: ["driving"],
        negativeStyles: [],
      },
      conditionStrength: "xhigh",
    });

    const wire = toElevenLabsCompositionPlan(plan);
    expect(wire).toEqual({
      chunks: [
        {
          text: "[Layer] Driving drums",
          duration_ms: 8000,
          positive_styles: ["driving"],
          negative_styles: [],
          conditioning_ref: {
            song_id: "source-song",
            range: { start_ms: 1000, end_ms: 5000 },
          },
          condition_strength: "xhigh",
        },
      ],
    });
    expect(JSON.stringify(wire)).not.toMatch(/force_instrumental|store_for_inpainting|"prompt"/);
  });

  it("maps time-stretched clips at the source's own tempo", () => {
    expect(
      mapReferenceConditioningSelectionToSourceRangeMs(
        {
          clipId: "clip-stretched",
          trackId: "track-1",
          startBeat: 0,
          durationBeats: 32,
          sourceOffsetBeats: 0,
          sourceSecondsPerBeat: 0.4,
        },
        { tempoBpm: 120, beatsPerBar: 4, barRange: { startBar: 0, endBar: 8 } },
      ),
    ).toEqual({
      ok: true,
      range: {
        sourceWindowMs: { startMs: 0, endMs: 12_800 },
        referenceRangeMs: { startMs: 0, endMs: 12_800 },
      },
    });
  });
});

it("accepts bars that end where a clip on a triplet does", () => {
  expect(
    mapReferenceConditioningSelectionToSourceRangeMs(
      { ...CLIP, startBeat: 13 / 3, durationBeats: 47 / 3, sourceOffsetBeats: 1 },
      { tempoBpm: 80, beatsPerBar: 4, barRange: { startBar: 2, endBar: 5 } },
    ),
  ).toMatchObject({ ok: true, range: { sourceWindowMs: { endMs: 12_499 } } });
});
