/**
 * Cryptographic fingerprint of raw asset bytes for cache keys.
 * Returns a short opaque hex string; never expose full paths or raw bytes.
 */
export async function fingerprintAssetBytes(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}
