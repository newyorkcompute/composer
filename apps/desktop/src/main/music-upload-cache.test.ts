import { describe, expect, it } from "vitest";
import {
  createMusicUploadCache,
  fingerprint,
  normalizeUploadAssetPath,
} from "./music-upload-cache";

describe("music upload cache", () => {
  it("reuses cached song IDs for matching project, path, and bytes", () => {
    const cache = createMusicUploadCache();
    const key = {
      accountFingerprint: "account-a",
      projectGeneration: 1,
      assetPath: normalizeUploadAssetPath("assets/clip.mp3"),
      contentFingerprint: fingerprint(Uint8Array.from([1, 2, 3])),
    };

    cache.set(key, "song-a");
    expect(cache.get(key)).toBe("song-a");
  });

  it("does not reuse across different accounts, bytes, paths, or project generations", () => {
    const cache = createMusicUploadCache();
    const bytes = Uint8Array.from([1, 2, 3]);
    const base = {
      accountFingerprint: "account-a",
      projectGeneration: 1,
      assetPath: "assets/clip.mp3",
      contentFingerprint: fingerprint(bytes),
    };
    cache.set(base, "song-a");

    expect(
      cache.get({
        ...base,
        contentFingerprint: fingerprint(Uint8Array.from([9, 9, 9])),
      }),
    ).toBeUndefined();
    expect(
      cache.get({
        ...base,
        assetPath: "assets/other.mp3",
      }),
    ).toBeUndefined();
    expect(
      cache.get({
        ...base,
        projectGeneration: 2,
      }),
    ).toBeUndefined();
    expect(
      cache.get({
        ...base,
        accountFingerprint: "account-b",
      }),
    ).toBeUndefined();
  });

  it("evicts oldest entries when the cache is full", () => {
    const cache = createMusicUploadCache(2);
    const first = {
      accountFingerprint: "account-a",
      projectGeneration: 0,
      assetPath: "assets/a.mp3",
      contentFingerprint: fingerprint(Uint8Array.from([1])),
    };
    const second = {
      accountFingerprint: "account-a",
      projectGeneration: 0,
      assetPath: "assets/b.mp3",
      contentFingerprint: fingerprint(Uint8Array.from([2])),
    };
    const third = {
      accountFingerprint: "account-a",
      projectGeneration: 0,
      assetPath: "assets/c.mp3",
      contentFingerprint: fingerprint(Uint8Array.from([3])),
    };

    cache.set(first, "song-a");
    cache.set(second, "song-b");
    cache.set(third, "song-c");

    expect(cache.get(first)).toBeUndefined();
    expect(cache.get(second)).toBe("song-b");
    expect(cache.get(third)).toBe("song-c");
    expect(cache.size()).toBe(2);
  });
});
