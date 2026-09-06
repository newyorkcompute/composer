import { describe, expect, it } from "vitest";
import {
  buildAnalysisCacheKeyParts,
  fallbackFingerprint,
} from "./asset-byte-fingerprint";
import { AUDIO_ANALYSIS_ALGORITHM_VERSION } from "@composer/desktop/shared/audio-analysis-schema";

describe("asset-byte-fingerprint", () => {
  it("builds deterministic cache key parts", () => {
    const key = buildAnalysisCacheKeyParts({
      namespace: "session-1",
      fingerprint: "abc123",
      startSample: 0,
      endSample: 48_000,
      algorithmVersion: AUDIO_ANALYSIS_ALGORITHM_VERSION,
    });
    expect(key).toContain("session-1");
    expect(key).toContain("abc123");
  });

  it("fallback fingerprint is deterministic", () => {
    const data = new Uint8Array([1, 2, 3, 4]);
    expect(fallbackFingerprint(data)).toBe(fallbackFingerprint(data));
    expect(fallbackFingerprint(new Uint8Array([5, 6]))).not.toBe(
      fallbackFingerprint(data),
    );
  });
});
