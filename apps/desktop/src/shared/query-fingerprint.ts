import type { BarRange } from "@composer/song/types";
import { buildScopeFingerprint, type ScopeFingerprintInput } from "./scope-fingerprint";

export interface QueryFingerprintInput {
  barRange: BarRange;
  clipId?: string;
  trackId?: string;
}

/**
 * Fingerprint of an explicit getMidiNotes query (bar range + optional filters).
 * Differs from selection scopeFingerprint when the tool args override selection.
 */
export function buildQueryFingerprint(input: QueryFingerprintInput): string {
  const clip = input.clipId ?? "";
  const track = input.trackId ?? "";
  return `br:${input.barRange.startBar}-${input.barRange.endBar};c:${clip};t:${track}`;
}

export { buildScopeFingerprint, type ScopeFingerprintInput };
