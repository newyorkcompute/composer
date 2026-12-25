import { describe, expect, it } from "vitest";
import { MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH } from "@composer/song/composition-plan";
import { toElevenLabsCompositionPlan, tryMapElevenLabsCompositionPlanBody } from "./elevenlabs-plan";

describe("tryMapElevenLabsCompositionPlanBody", () => {
  it("reads back the plan that is sent", () => {
    const plan = {
      chunks: [
        {
          kind: "audioReference" as const,
          songId: "song",
          rangeMs: { startMs: 0, endMs: 3_000 },
        },
        {
          kind: "generation" as const,
          text: "Chorus",
          durationMs: 4_000,
          positiveStyles: ["warm"],
          negativeStyles: ["harsh"],
          contextAdherence: "high" as const,
          conditioningRef: { songId: "song", rangeMs: { startMs: 0, endMs: 3_000 } },
          conditionStrength: "medium" as const,
        },
      ],
    };
    expect(tryMapElevenLabsCompositionPlanBody(toElevenLabsCompositionPlan(plan))).toEqual({
      ok: true,
      plan,
    });
  });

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

  it("accepts generation chunks with text longer than the legacy 2000-character cap", () => {
    const longText = "x".repeat(MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH);
    const result = tryMapElevenLabsCompositionPlanBody({
      chunks: [
        {
          text: longText,
          duration_ms: 5000,
          positive_styles: ["ambient"],
          negative_styles: [],
        },
      ],
    });

    expect(result).toEqual({
      ok: true,
      plan: {
        chunks: [
          {
            kind: "generation",
            text: longText,
            durationMs: 5000,
            positiveStyles: ["ambient"],
            negativeStyles: [],
          },
        ],
      },
    });
  });

  it("rejects generation chunks with text above the ElevenLabs limit", () => {
    const tooLong = "x".repeat(MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH + 1);
    expect(
      tryMapElevenLabsCompositionPlanBody({
        chunks: [
          {
            text: tooLong,
            duration_ms: 5000,
            positive_styles: ["ambient"],
            negative_styles: [],
          },
        ],
      }),
    ).toEqual({ ok: false, unusable: true });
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
