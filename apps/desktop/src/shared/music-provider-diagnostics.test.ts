import { describe, expect, it } from "vitest";
import {
  extractCompositionPlanSuggestion,
  extractRequestId,
  formatMusicProviderErrorMessage,
  parseMusicProviderDiagnostics,
  redactApiKey,
} from "./music-provider-diagnostics";

describe("music provider diagnostics", () => {
  it("extracts request IDs from headers and nested bodies", () => {
    const headers = new Headers({
      "request-id": "req-header-123",
    });
    expect(extractRequestId(undefined, headers)).toBe("req-header-123");
    expect(
      extractRequestId(
        { detail: { request_id: "req-body-456" } },
        new Headers(),
      ),
    ).toBe("req-body-456");
  });

  it("maps composition plan suggestions through the schema", () => {
    const suggestion = extractCompositionPlanSuggestion({
      detail: {
        composition_plan_suggestion: {
          chunks: [
            {
              text: "Safer intro",
              duration_ms: 5000,
              positive_styles: ["ambient"],
              negative_styles: ["harsh"],
            },
          ],
        },
      },
    });

    expect(suggestion).toEqual({
      plan: {
        chunks: [
          {
            kind: "generation",
            text: "Safer intro",
            durationMs: 5000,
            positiveStyles: ["ambient"],
            negativeStyles: ["harsh"],
          },
        ],
      },
    });
  });

  it("marks invalid composition plan suggestions as unusable", () => {
    expect(
      extractCompositionPlanSuggestion({
        detail: {
          composition_plan_suggestion: {
            chunks: [{ text: "Missing duration" }],
          },
        },
      }),
    ).toEqual({ unusable: true });
  });

  it("formats stable user-actionable errors with retry-after and request IDs", () => {
    const message = formatMusicProviderErrorMessage({
      status: 429,
      requestId: "req-789",
      retryAfterMs: 15_000,
    });

    expect(message).toBe(
      "ElevenLabs rate limit exceeded. Try again in 15 seconds. (Request ID: req-789)",
    );
  });

  it("formats unusable composition plan suggestions", () => {
    const message = formatMusicProviderErrorMessage({
      status: 422,
      promptSuggestion: "Use original styles only.",
      compositionPlanSuggestionUnusable: true,
    });

    expect(message).toBe(
      "ElevenLabs rejected the composition plan. Use original styles only. The provider returned a corrected plan that could not be applied automatically.",
    );
  });

  it("preserves mixed audio-reference and generation plan suggestions", () => {
    const suggestion = extractCompositionPlanSuggestion({
      detail: {
        composition_plan_suggestion: {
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
        },
      },
    });

    expect(suggestion.plan?.chunks).toEqual([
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

  it("marks mixed plans with invalid audio references as unusable", () => {
    expect(
      extractCompositionPlanSuggestion({
        detail: {
          composition_plan_suggestion: {
            chunks: [
              { song_id: "stored-song" },
              {
                text: "Replacement section",
                duration_ms: 4000,
                positive_styles: ["warm"],
                negative_styles: [],
              },
            ],
          },
        },
      }),
    ).toEqual({ unusable: true });
  });

  it("redacts API keys from provider messages", () => {
    expect(redactApiKey("failed for key secret-key", "secret-key")).toBe(
      "failed for key [REDACTED]",
    );
  });

  it("parses diagnostics from provider responses", () => {
    const headers = new Headers({
      "retry-after": "20",
      "x-request-id": "req-999",
    });
    const diagnostics = parseMusicProviderDiagnostics(
      422,
      {
        detail: {
          prompt_suggestion: "Try an original groove.",
        },
      },
      headers,
    );

    expect(diagnostics).toMatchObject({
      status: 422,
      requestId: "req-999",
      promptSuggestion: "Try an original groove.",
      retryAfterMs: 20_000,
    });
  });
});
