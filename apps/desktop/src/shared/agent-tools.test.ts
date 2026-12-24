import { describe, expect, it } from "vitest";

import { AGENT_TOOL_DEFINITIONS } from "./agent-tools";
import { MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH } from "@composer/song/composition-plan";

describe("generateAudioFromPlan tool schema", () => {
  const schema = AGENT_TOOL_DEFINITIONS.generateAudioFromPlan.inputSchema;

  function planWithChunkText(text: string) {
    return {
      compositionPlan: {
        chunks: [
          {
            text,
            durationMs: 5000,
            positiveStyles: ["ambient"],
            negativeStyles: [],
          },
        ],
      },
    };
  }

  it("accepts chunk text up to the ElevenLabs limit", () => {
    const text = "x".repeat(MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH);
    expect(schema.safeParse(planWithChunkText(text)).success).toBe(true);
  });

  it("rejects chunk text above the ElevenLabs limit", () => {
    const text = "x".repeat(MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH + 1);
    expect(schema.safeParse(planWithChunkText(text)).success).toBe(false);
  });

  it("keeps draftCompositionPlan prompt capped at 2000 characters", () => {
    const draftSchema = AGENT_TOOL_DEFINITIONS.draftCompositionPlan.inputSchema;
    expect(draftSchema.safeParse({ prompt: "x".repeat(2000) }).success).toBe(true);
    expect(draftSchema.safeParse({ prompt: "x".repeat(2001) }).success).toBe(false);
  });
});