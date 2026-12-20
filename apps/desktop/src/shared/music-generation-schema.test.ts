import { describe, expect, it } from "vitest";

import {
  compositionPlanGenerationChunkSchema,
  createGenerationCompositionPlan,
  MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH,
} from "./music-generation-schema";

describe("compositionPlanGenerationChunkSchema text length", () => {
  const baseChunk = {
    kind: "generation" as const,
    durationMs: 5000,
    positiveStyles: ["ambient"],
    negativeStyles: [] as string[],
  };

  it("accepts chunk text up to the ElevenLabs limit", () => {
    const text = "x".repeat(MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH);
    expect(compositionPlanGenerationChunkSchema.parse({ ...baseChunk, text })).toEqual({
      ...baseChunk,
      text,
    });
  });

  it("rejects chunk text above the ElevenLabs limit", () => {
    const text = "x".repeat(MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH + 1);
    expect(
      compositionPlanGenerationChunkSchema.safeParse({ ...baseChunk, text }).success,
    ).toBe(false);
  });

  it("accepts full plans with long section text", () => {
    const text = "x".repeat(3000);
    expect(
      createGenerationCompositionPlan([
        {
          text,
          durationMs: 5000,
          positiveStyles: ["ambient"],
          negativeStyles: [],
        },
      ]).chunks[0],
    ).toMatchObject({ kind: "generation", text });
  });
});