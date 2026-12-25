import { describe, expect, it } from "vitest";
import { createGenerationCompositionPlan } from "@composer/song/composition-plan";
import { parseDetailedStreamProviderError } from "./elevenlabs-stream-error";

const API_KEY = "sk-test-api-key-1234567890";

describe("elevenlabs-stream-error", () => {
  it("extracts allowlisted provider error fields from nested payloads", () => {
    const correctedPlan = createGenerationCompositionPlan([
      {
        text: "Safer intro",
        durationMs: 5000,
        positiveStyles: ["ambient"],
        negativeStyles: [],
      },
    ]);

    const details = parseDetailedStreamProviderError({
      status: 422,
      message: "Invalid composition plan",
      request_id: "req-plan-123",
      prompt_suggestion: "Use original styles only.",
      composition_plan_suggestion: {
        chunks: correctedPlan.chunks
          .filter((chunk) => chunk.kind === "generation")
          .map((chunk) => ({
            text: chunk.text,
            duration_ms: chunk.durationMs,
            positive_styles: chunk.positiveStyles,
            negative_styles: chunk.negativeStyles,
          })),
      },
      raw_payload: { secret: "must-not-leak" },
      authorization: `Bearer ${API_KEY}`,
    });

    expect(details).toMatchObject({
      message: "Invalid composition plan",
      requestId: "req-plan-123",
      promptSuggestion: "Use original styles only.",
      status: 422,
    });
    expect(details.compositionPlanSuggestion).toEqual(correctedPlan);
    expect(JSON.stringify(details)).not.toContain("must-not-leak");
    expect(JSON.stringify(details)).not.toContain(API_KEY);
  });

  it("says when a corrected plan can't be used", () => {
    expect(
      parseDetailedStreamProviderError({
        message: "Invalid composition plan",
        composition_plan_suggestion: { chunks: [{ text: "No length" }] },
      }),
    ).toMatchObject({ compositionPlanSuggestionUnusable: true });
  });

  it("bounds extracted fields and omits non-allowlisted payload keys", () => {
    const details = parseDetailedStreamProviderError({
      message: "quota exceeded",
      request_id: "req-404",
      prompt_suggestion: "Shorten the prompt.",
      secret_field: "must-not-leak",
      nested: { authorization: `Bearer ${API_KEY}` },
    });

    expect(details).toEqual({
      message: "quota exceeded",
      requestId: "req-404",
      promptSuggestion: "Shorten the prompt.",
    });
    expect(JSON.stringify(details)).not.toContain("must-not-leak");
    expect(JSON.stringify(details)).not.toContain(API_KEY);
  });
});
