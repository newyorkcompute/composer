import { describe, expect, it } from "vitest";
import {
  computeInpaintSourceWindowMs,
  mapInpaintSelectionToSourceRangeMs,
  resolveInpaintBarRangeForClip,
} from "./music-inpaint-range";

const clip = {
  clipId: "clip-1",
  trackId: "track-1",
  startBeat: 8,
  durationBeats: 16,
  sourceOffsetBeats: 4,
};

describe("computeInpaintSourceWindowMs", () => {
  it("derives the visible source window from offset and duration", () => {
    expect(computeInpaintSourceWindowMs(clip, 120)).toEqual({
      startMs: 2_000,
      endMs: 10_000,
    });
  });
});

describe("mapInpaintSelectionToSourceRangeMs", () => {
  it("maps bar ranges with source offsets and tempo", () => {
    const result = mapInpaintSelectionToSourceRangeMs(clip, {
      tempoBpm: 120,
      beatsPerBar: 4,
      barRange: { startBar: 2, endBar: 4 },
    });

    expect(result).toEqual({
      ok: true,
      range: {
        sourceWindowMs: { startMs: 2_000, endMs: 10_000 },
        replaceRangeMs: { startMs: 2_000, endMs: 6_000 },
      },
    });
  });

  it("rejects partial overlap outside the clip", () => {
    const result = mapInpaintSelectionToSourceRangeMs(clip, {
      tempoBpm: 120,
      beatsPerBar: 4,
      barRange: { startBar: 1, endBar: 4 },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("partial-overlap");
    }
  });

  it("rejects ranges shorter than 3 seconds", () => {
    const result = mapInpaintSelectionToSourceRangeMs(clip, {
      tempoBpm: 120,
      beatsPerBar: 4,
      barRange: { startBar: 2, endBar: 3 },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("range-too-short");
    }
  });

  it("rejects selections that leave a sub-minimum prefix reference slice", () => {
    const result = mapInpaintSelectionToSourceRangeMs(
      {
        clipId: "clip-1",
        trackId: "track-1",
        startBeat: 0,
        durationBeats: 80,
        sourceOffsetBeats: 0,
      },
      {
        tempoBpm: 1500,
        beatsPerBar: 1,
        barRange: { startBar: 1, endBar: 76 },
      },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("reference-slice-too-short");
    }
  });
});

describe("resolveInpaintBarRangeForClip", () => {
  it("keeps a valid in-clip selection", () => {
    expect(
      resolveInpaintBarRangeForClip(clip, 4, { startBar: 2, endBar: 4 }),
    ).toEqual({ startBar: 2, endBar: 4 });
  });

  it("uses ceil/floor whole bars when selection is outside the clip", () => {
    expect(resolveInpaintBarRangeForClip(clip, 4, { startBar: 0, endBar: 1 })).toEqual({
      startBar: 2,
      endBar: 6,
    });
  });

  it("chooses whole bars for clips starting mid-bar", () => {
    const midBarClip = {
      ...clip,
      startBeat: 10,
      durationBeats: 12,
    };
    expect(resolveInpaintBarRangeForClip(midBarClip, 4, null)).toEqual({
      startBar: 3,
      endBar: 5,
    });
  });

  it("maps time-stretched clips at the source's own tempo", () => {
    const outcome = mapInpaintSelectionToSourceRangeMs(
      {
        clipId: "clip-stretched",
        trackId: "track-1",
        startBeat: 0,
        durationBeats: 32,
        sourceOffsetBeats: 4,
        sourceSecondsPerBeat: 0.6,
      },
      { tempoBpm: 120, beatsPerBar: 4, barRange: { startBar: 1, endBar: 3 } },
    );
    expect(outcome).toEqual({
      ok: true,
      range: {
        sourceWindowMs: { startMs: 2_400, endMs: 21_600 },
        replaceRangeMs: { startMs: 4_800, endMs: 9_600 },
      },
    });
  });
});

it("accepts bars that end where a clip on a triplet does", () => {
  expect(
    mapInpaintSelectionToSourceRangeMs(
      { ...clip, startBeat: 13 / 3, durationBeats: 47 / 3, sourceOffsetBeats: 1 },
      { tempoBpm: 80, beatsPerBar: 4, barRange: { startBar: 2, endBar: 5 } },
    ),
  ).toMatchObject({ ok: true, range: { sourceWindowMs: { endMs: 12_499 } } });
});
