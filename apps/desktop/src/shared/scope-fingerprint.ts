import type { BarRange } from "@composer/song/types";

const MAX_FINGERPRINT_LENGTH = 512;
const FNV_OFFSET_BASIS_64 = 0xcbf29ce484222325n;
const FNV_PRIME_64 = 0x100000001b3n;
const FNV_OFFSET_BASIS_ALT = 0x14650fb0739d0383n;
const MASK_64 = 0xffff_ffff_ffff_ffffn;

/** 128-bit FNV-1a digest rendered as 32 lowercase hex chars. */
function hashString(value: string): string {
  let hashA = FNV_OFFSET_BASIS_64;
  let hashB = FNV_OFFSET_BASIS_ALT;
  for (let i = 0; i < value.length; i += 1) {
    const code = BigInt(value.charCodeAt(i));
    hashA = ((hashA ^ code) * FNV_PRIME_64) & MASK_64;
    hashB = ((hashB ^ (code + 0x9en)) * FNV_PRIME_64) & MASK_64;
  }
  const partA = hashA.toString(16).padStart(16, "0");
  const partB = hashB.toString(16).padStart(16, "0");
  return `${partA}${partB}`;
}

export interface ScopeFingerprintInput {
  trackIds: readonly string[];
  clipIds: readonly string[];
  noteIds: readonly string[];
  barRange: BarRange | null;
}

/**
 * Stable fingerprint of the user's current edit scope (sorted ids + bar range).
 * Tool outputs tagged with a different fingerprint are stale for surgical edits.
 */
export function buildScopeFingerprint(input: ScopeFingerprintInput): string {
  const tracks = [...input.trackIds].sort().join("|");
  const clips = [...input.clipIds].sort().join("|");
  const notes = [...input.noteIds].sort().join("|");
  const bar = input.barRange
    ? `${input.barRange.startBar}-${input.barRange.endBar}`
    : "";

  const raw = `t:${tracks};c:${clips};n:${notes};br:${bar}`;
  if (raw.length <= MAX_FINGERPRINT_LENGTH) {
    return raw;
  }
  return `h:${hashString(raw)}`;
}
