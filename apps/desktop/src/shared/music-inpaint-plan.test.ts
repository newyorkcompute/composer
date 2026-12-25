import { describe, expect, it } from "vitest";
import { toElevenLabsCompositionPlan } from "@composer/ai-music/elevenlabs-plan";
import {
  buildExtendCompositionPlan,
  buildInpaintCompositionPlan,
  InpaintPlanError,
} from "./music-inpaint-plan";
import { mapInpaintSelectionToSourceRangeMs } from "./music-inpaint-range";

describe("buildInpaintCompositionPlan", () => {
  it("builds prefix, generation, and suffix chunks within the source window", () => {
    const plan = buildInpaintCompositionPlan({
      songId: "song-1",
      sourceWindowMs: { startMs: 2_000, endMs: 12_000 },
      replaceRangeMs: { startMs: 5_000, endMs: 9_000 },
      generationChunk: {
        text: "[Chorus] Bigger drums",
        positiveStyles: ["anthemic"],
        negativeStyles: ["sparse"],
      },
    });

    expect(plan.chunks).toHaveLength(3);
    expect(plan.chunks[0]).toMatchObject({
      kind: "audioReference",
      songId: "song-1",
      rangeMs: { startMs: 2_000, endMs: 5_000 },
    });
    expect(plan.chunks[1]).toMatchObject({
      kind: "generation",
      durationMs: 4_000,
      text: "[Chorus] Bigger drums",
    });
    expect(plan.chunks[2]).toMatchObject({
      kind: "audioReference",
      rangeMs: { startMs: 9_000, endMs: 12_000 },
    });
  });

  it("supports full-clip replacement without reference chunks", () => {
    const plan = buildInpaintCompositionPlan({
      songId: "song-1",
      sourceWindowMs: { startMs: 2_000, endMs: 8_000 },
      replaceRangeMs: { startMs: 2_000, endMs: 8_000 },
      generationChunk: {
        text: "[Full clip]",
        positiveStyles: ["warm"],
        negativeStyles: [],
      },
    });

    expect(plan.chunks).toHaveLength(1);
    expect(plan.chunks[0]?.kind).toBe("generation");
  });

  it("rejects nonzero prefix slices below the provider minimum", () => {
    expect(() =>
      buildInpaintCompositionPlan({
        songId: "song-1",
        sourceWindowMs: { startMs: 2_000, endMs: 10_000 },
        replaceRangeMs: { startMs: 2_040, endMs: 8_000 },
        generationChunk: {
          text: "[Edit]",
          positiveStyles: ["warm"],
          negativeStyles: [],
        },
      }),
    ).toThrow(InpaintPlanError);
  });

  it("serializes nonzero source offsets through provider payload mapping", () => {
    const clip = {
      clipId: "clip-1",
      trackId: "track-1",
      startBeat: 8,
      durationBeats: 16,
      sourceOffsetBeats: 4,
    };
    const mapped = mapInpaintSelectionToSourceRangeMs(clip, {
      tempoBpm: 120,
      beatsPerBar: 4,
      barRange: { startBar: 2, endBar: 4 },
    });
    expect(mapped.ok).toBe(true);
    if (!mapped.ok) return;

    const plan = buildInpaintCompositionPlan({
      songId: "stored-song",
      sourceWindowMs: mapped.range.sourceWindowMs,
      replaceRangeMs: mapped.range.replaceRangeMs,
      generationChunk: {
        text: "[Edit] Warmer tone",
        positiveStyles: ["warm"],
        negativeStyles: [],
      },
    });

    expect(toElevenLabsCompositionPlan(plan)).toEqual({
      chunks: [
        {
          text: "[Edit] Warmer tone",
          duration_ms: 4_000,
          positive_styles: ["warm"],
          negative_styles: [],
        },
        {
          song_id: "stored-song",
          range: { start_ms: 6_000, end_ms: 10_000 },
        },
      ],
    });
  });
});

describe("buildExtendCompositionPlan", () => {
  it.each([
    ["start", 2_000, ["new", [2_000, 12_000]]],
    ["middle", 6_000, [[2_000, 6_000], "new", [6_000, 12_000]]],
    ["end", 12_000, [[2_000, 12_000], "new"]],
  ] as const)("keeps the clip's audio around a new part at the %s", (place, atMs, expected) => {
    const { chunks } = buildExtendCompositionPlan("song-1", {
      place,
      atMs,
      sourceWindowMs: { startMs: 2_000, endMs: 12_000 },
      addedMs: 8_000,
      prompt: "[Breakdown] only pads",
      lyrics: "Stay a while",
    });
    expect(
      chunks.map((chunk) =>
        chunk.kind === "generation" ? "new" : [chunk.rangeMs.startMs, chunk.rangeMs.endMs],
      ),
    ).toEqual(expected);
    expect(chunks.find(({ kind }) => kind === "generation")).toMatchObject({
      durationMs: 8_000,
      text: "[Breakdown] only pads\nStay a while",
    });
  });
});
