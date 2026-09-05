import { describe, expect, it } from "vitest";
import {
  calculateExponentialBackoffDelayMs,
  calculateRetryDelayMs,
  isNonRetryableClientError,
  isRetryableComposeStatus,
  isRetryablePlanDraftStatus,
  isTransientNetworkError,
  MAX_RETRY_ATTEMPTS,
  MAX_RETRY_TOTAL_DELAY_MS,
  parseRetryAfterMs,
  shouldRetryCompose,
  shouldRetryPlanDraft,
} from "./music-retry-policy";

describe("parseRetryAfterMs", () => {
  it("parses Retry-After seconds", () => {
    expect(parseRetryAfterMs("30")).toBe(30_000);
  });

  it("parses Retry-After zero as immediate retry", () => {
    expect(parseRetryAfterMs("0")).toBe(0);
  });

  it("parses past Retry-After HTTP dates as zero delay", () => {
    const nowMs = Date.parse("2026-09-05T18:00:00.000Z");
    expect(parseRetryAfterMs("Sat, 05 Sep 2026 17:59:59 GMT", nowMs)).toBe(0);
  });

  it("parses Retry-After HTTP dates", () => {
    const nowMs = Date.parse("2026-09-05T18:00:00.000Z");
    expect(
      parseRetryAfterMs("Sat, 05 Sep 2026 18:00:30 GMT", nowMs),
    ).toBe(30_000);
  });
});

describe("retry policy helpers", () => {
  it("allows compose retries only for 429", () => {
    expect(isRetryableComposeStatus(429)).toBe(true);
    expect(isRetryableComposeStatus(503)).toBe(false);
    expect(isRetryableComposeStatus(500)).toBe(false);
  });

  it("allows plan retries for 429 and 503", () => {
    expect(isRetryablePlanDraftStatus(429)).toBe(true);
    expect(isRetryablePlanDraftStatus(503)).toBe(true);
    expect(isRetryablePlanDraftStatus(500)).toBe(false);
  });

  it("treats other 4xx as non-retryable", () => {
    expect(isNonRetryableClientError(422)).toBe(true);
    expect(isNonRetryableClientError(401)).toBe(true);
    expect(isNonRetryableClientError(429)).toBe(false);
  });

  it("detects transient network failures", () => {
    expect(isTransientNetworkError(new TypeError("fetch failed"))).toBe(true);
    const resetError = new Error("socket reset");
    (resetError as NodeJS.ErrnoException).code = "ECONNRESET";
    expect(isTransientNetworkError(resetError)).toBe(true);
  });

  it("honors Retry-After over exponential backoff", () => {
    expect(
      calculateRetryDelayMs({
        attempt: 2,
        retryAfterMs: 12_000,
      }),
    ).toBe(12_000);
  });

  it("preserves zero Retry-After delay for immediate retry", () => {
    expect(
      calculateRetryDelayMs({
        attempt: 2,
        retryAfterMs: 0,
      }),
    ).toBe(0);
  });

  it("uses deterministic jitter when random is injected", () => {
    expect(
      calculateExponentialBackoffDelayMs(2, {
        random: () => 0,
      }),
    ).toBe(1_000);
  });

  it("stops compose retries after attempt and delay bounds", () => {
    expect(shouldRetryCompose(429, MAX_RETRY_ATTEMPTS, 0)).toBe(false);
    expect(
      shouldRetryCompose(429, 1, MAX_RETRY_TOTAL_DELAY_MS),
    ).toBe(false);
  });

  it("retries plan drafts on transient network failures", () => {
    expect(
      shouldRetryPlanDraft(undefined, new TypeError("fetch failed"), 1, 0),
    ).toBe(true);
    expect(
      shouldRetryPlanDraft(422, new Error("bad request"), 1, 0),
    ).toBe(false);
  });
});
