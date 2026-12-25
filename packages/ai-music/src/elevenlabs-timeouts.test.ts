import { describe, expect, it } from "vitest";
import { createGenerationCompositionPlan } from "@composer/song/composition-plan";
import {
  calculateComposeTimeoutMs,
  calculatePlanDraftTimeoutMs,
  calculateMusicUploadTimeoutMs,
  getCompositionPlanTotalDurationMs,
  MAX_COMPOSE_TIMEOUT_MS,
  MAX_MUSIC_UPLOAD_TIMEOUT_MS,
  MIN_COMPOSE_TIMEOUT_MS,
  MIN_MUSIC_UPLOAD_TIMEOUT_MS,
  MUSIC_UPLOAD_TIMEOUT_MS_PER_MB,
} from "./elevenlabs-timeouts";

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

describe("getCompositionPlanTotalDurationMs", () => {
  it("sums chunk durations", () => {
    expect(
      getCompositionPlanTotalDurationMs(
        createGenerationCompositionPlan([
          { text: "Intro", durationMs: 5_000, positiveStyles: ["ambient"], negativeStyles: [] },
          { text: "Outro", durationMs: 7_000, positiveStyles: ["smooth"], negativeStyles: [] },
        ]),
      ),
    ).toBe(12_000);
  });
});

describe("calculateMusicUploadTimeoutMs", () => {
  it("uses the one-megabyte floor for sub-megabyte files", () => {
    expect(calculateMusicUploadTimeoutMs(1)).toBe(
      MIN_MUSIC_UPLOAD_TIMEOUT_MS + MUSIC_UPLOAD_TIMEOUT_MS_PER_MB,
    );
    expect(calculateMusicUploadTimeoutMs(512 * 1024)).toBe(
      MIN_MUSIC_UPLOAD_TIMEOUT_MS + MUSIC_UPLOAD_TIMEOUT_MS_PER_MB,
    );
  });

  it("scales with file size in megabytes", () => {
    const twoMegabytes = 2 * 1024 * 1024;
    expect(calculateMusicUploadTimeoutMs(twoMegabytes)).toBe(
      MIN_MUSIC_UPLOAD_TIMEOUT_MS + 2 * MUSIC_UPLOAD_TIMEOUT_MS_PER_MB,
    );
  });

  it("caps the timeout at the configured maximum", () => {
    expect(calculateMusicUploadTimeoutMs(100 * 1024 * 1024)).toBe(
      MAX_MUSIC_UPLOAD_TIMEOUT_MS,
    );
  });
});
