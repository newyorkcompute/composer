import { describe, expect, it } from "vitest";
import {
  fallbackFingerprint,
} from "./asset-byte-fingerprint";

describe("asset-byte-fingerprint", () => {
  it("fallback fingerprint is deterministic", () => {
    const data = new Uint8Array([1, 2, 3, 4]);
    expect(fallbackFingerprint(data)).toBe(fallbackFingerprint(data));
    expect(fallbackFingerprint(new Uint8Array([5, 6]))).not.toBe(
      fallbackFingerprint(data),
    );
  });
});
