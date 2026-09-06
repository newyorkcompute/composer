/**
 * Cryptographic fingerprint of raw asset bytes for cache keys.
 * Returns a short opaque hex string; never expose full paths or raw bytes.
 */
export async function fingerprintAssetBytes(bytes: ArrayBuffer): Promise<string> {
  const data = new Uint8Array(bytes);
  if (typeof crypto !== "undefined" && crypto.subtle?.digest) {
    const digest = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  }
  return fallbackFingerprint(data);
}

/** Deterministic non-cryptographic fallback for environments without SubtleCrypto. */
export function fallbackFingerprint(data: Uint8Array): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < data.length; i += 1) {
    hash ^= data[i] ?? 0;
    hash = Math.imul(hash, 0x01000193);
  }
  const lengthPart = data.length.toString(16).padStart(8, "0");
  const hashPart = (hash >>> 0).toString(16).padStart(8, "0");
  return `fnv1a-${lengthPart}-${hashPart}`;
}

export function buildAnalysisCacheKeyParts(input: {
  namespace: string;
  fingerprint: string;
  startSample: number;
  endSample: number;
  algorithmVersion: number;
}): string {
  return [
    input.namespace,
    input.fingerprint,
    String(input.startSample),
    String(input.endSample),
    String(input.algorithmVersion),
  ].join("\0");
}
