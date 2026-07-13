import { describe, expect, it, beforeEach } from "vitest";
import { assetByteCache } from "./asset-byte-cache";
import { getSharedByteCache } from "./waveform-byte-cache-bridge";
import {
  clearWaveformCache,
  resetWaveformCacheForSession,
  waveformCache,
} from "./waveform-cache";

describe("resetWaveformCacheForSession", () => {
  beforeEach(() => {
    clearWaveformCache();
  });

  it("does not throw and syncs waveform + byte cache namespaces", () => {
    expect(getSharedByteCache()).toBe(assetByteCache);
    expect(() => resetWaveformCacheForSession("9:proj-a")).not.toThrow();
    expect(waveformCache.getNamespace()).toBe("9:proj-a");
    expect(assetByteCache.getNamespace()).toBe("9:proj-a");
  });
});
