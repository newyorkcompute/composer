import { describe, expect, it } from "vitest";
import { tryMapElevenLabsCompositionPlanBody } from "./music-composition-plan-mapping";

describe("tryMapElevenLabsCompositionPlanBody", () => {
  it("maps generation-only draft plans", () => {
    const result = tryMapElevenLabsCompositionPlanBody({
      chunks: [
        {
          text: "Warm intro",
          duration_ms: 5000,
          positive_styles: ["ambient"],
          negative_styles: ["harsh"],
        },
      ],
    });

    expect(result).toEqual({
      ok: true,
      plan: {
        chunks: [
          {
            kind: "generation",
            text: "Warm intro",
            durationMs: 5000,
            positiveStyles: ["ambient"],
            negativeStyles: ["harsh"],
          },
        ],
      },
    });
  });

  it("preserves valid audio-reference chunks in mixed plans", () => {
    const result = tryMapElevenLabsCompositionPlanBody({
      chunks: [
        {
          song_id: "stored-song",
          range: { start_ms: 0, end_ms: 3000 },
        },
        {
          text: "Replacement section",
          duration_ms: 4000,
          positive_styles: ["warm"],
          negative_styles: [],
        },
      ],
    });

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.plan.chunks).toEqual([
      {
        kind: "audioReference",
        songId: "stored-song",
        rangeMs: { startMs: 0, endMs: 3000 },
      },
      {
        kind: "generation",
        text: "Replacement section",
        durationMs: 4000,
        positiveStyles: ["warm"],
        negativeStyles: [],
      },
    ]);
  });

  it("marks invalid audio-reference chunks as unusable", () => {
    expect(
      tryMapElevenLabsCompositionPlanBody({
        chunks: [
          { song_id: "stored-song" },
          {
            text: "Replacement section",
            duration_ms: 4000,
            positive_styles: ["warm"],
            negative_styles: [],
          },
        ],
      }),
    ).toEqual({ ok: false, unusable: true });
  });
});
