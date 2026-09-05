import { describe, expect, it } from "vitest";
import { createGenerationCompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import {
  calculateComposeTimeoutMs,
  calculatePlanDraftTimeoutMs,
  getComposeAudioDurationMs,
  MAX_COMPOSE_TIMEOUT_MS,
  MIN_COMPOSE_TIMEOUT_MS,
} from "./music-timeout-policy";

describe("calculateComposeTimeoutMs", () => {
  it("keeps a reasonable minimum for short prompts", () => {
    expect(calculateComposeTimeoutMs(5_000)).toBe(MIN_COMPOSE_TIMEOUT_MS);
    expect(calculateComposeTimeoutMs(3_000)).toBe(MIN_COMPOSE_TIMEOUT_MS);
  });

  it("scales with long plan durations instead of aborting at 90 seconds", () => {
    const tenMinutePlanMs = 600_000;
    const timeoutMs = calculateComposeTimeoutMs(tenMinutePlanMs);
    expect(timeoutMs).toBeGreaterThan(90_000);
    expect(timeoutMs).toBeLessThanOrEqual(MAX_COMPOSE_TIMEOUT_MS);
  });

  it("caps total compose wall time", () => {
    expect(calculateComposeTimeoutMs(900_000)).toBe(MAX_COMPOSE_TIMEOUT_MS);
  });
});

describe("calculatePlanDraftTimeoutMs", () => {
  it("keeps the existing minimum for short prompts", () => {
    expect(calculatePlanDraftTimeoutMs(5_000)).toBeGreaterThanOrEqual(60_000);
    expect(calculatePlanDraftTimeoutMs(5_000)).toBeLessThan(61_000);
  });

  it("scales gently for longer prompts and stays bounded", () => {
    expect(calculatePlanDraftTimeoutMs(600_000)).toBe(90_000);
    expect(calculatePlanDraftTimeoutMs(5_000_000)).toBe(180_000);
  });
});

describe("getComposeAudioDurationMs", () => {
  it("uses musicLengthMs for prompt-based requests", () => {
    expect(
      getComposeAudioDurationMs({
        prompt: "Warm pads",
        musicLengthMs: 12_000,
        projectGeneration: 0,
        requestId: "00000000-0000-4000-8000-000000000001",
      }),
    ).toBe(12_000);
  });

  it("sums chunk durations for plan-based requests", () => {
    expect(
      getComposeAudioDurationMs({
        compositionPlan: createGenerationCompositionPlan([
          {
            text: "Intro",
            durationMs: 5_000,
            positiveStyles: ["ambient"],
            negativeStyles: [],
          },
          {
            text: "Outro",
            durationMs: 7_000,
            positiveStyles: ["smooth"],
            negativeStyles: [],
          },
        ]),
        projectGeneration: 0,
        requestId: "00000000-0000-4000-8000-000000000001",
      }),
    ).toBe(12_000);
  });
});
