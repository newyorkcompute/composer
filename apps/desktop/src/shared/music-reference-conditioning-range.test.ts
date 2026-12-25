import { describe, expect, it } from "vitest";
import { mapReferenceConditioningSelectionToSourceRangeMs } from "./music-reference-conditioning-range";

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
