import { createHash } from "node:crypto";

export const DEFAULT_MUSIC_UPLOAD_CACHE_MAX_ENTRIES = 32;

export type MusicUploadCacheKey = {
  /** Song IDs belong to the account that uploaded them. */
  accountFingerprint: string;
  projectGeneration: number;
  assetPath: string;
  contentFingerprint: string;
};

export interface MusicUploadCache {
  get(key: MusicUploadCacheKey): string | undefined;
  set(key: MusicUploadCacheKey, songId: string): void;
  size(): number;
}

export function normalizeUploadAssetPath(assetPath: string): string {
  return assetPath.replaceAll("\\", "/");
}

export function fingerprint(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

function serializeUploadCacheKey(key: MusicUploadCacheKey): string {
  return `${key.accountFingerprint}:${key.projectGeneration}:${key.assetPath}:${key.contentFingerprint}`;
}

export function createMusicUploadCache(
  maxEntries = DEFAULT_MUSIC_UPLOAD_CACHE_MAX_ENTRIES,
): MusicUploadCache {
  const entries = new Map<string, string>();

  return {
    get(key) {
      const serialized = serializeUploadCacheKey(key);
      const songId = entries.get(serialized);
      if (songId === undefined) {
        return undefined;
      }
      entries.delete(serialized);
      entries.set(serialized, songId);
      return songId;
    },
    set(key, songId) {
      const serialized = serializeUploadCacheKey(key);
      if (entries.has(serialized)) {
        entries.delete(serialized);
      }
      entries.set(serialized, songId);
      while (entries.size > maxEntries) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) {
          break;
        }
        entries.delete(oldest);
      }
    },
    size() {
      return entries.size;
    },
  };
}
