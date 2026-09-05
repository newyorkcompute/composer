import { describe, expect, it } from "vitest";
import {
  MAX_MUSIC_UPLOAD_TIMEOUT_MS,
  MIN_MUSIC_UPLOAD_TIMEOUT_MS,
  MUSIC_UPLOAD_TIMEOUT_MS_PER_MB,
  calculateMusicUploadTimeoutMs,
} from "./music-inpaint-constants";

describe("calculateMusicUploadTimeoutMs", () => {
  it("uses the one-megabyte floor for sub-megabyte files", () => {
    expect(calculateMusicUploadTimeoutMs(1)).toBe(
      MIN_MUSIC_UPLOAD_TIMEOUT_MS + MUSIC_UPLOAD_TIMEOUT_MS_PER_MB,
    );
    expect(calculateMusicUploadTimeoutMs(512 * 1024)).toBe(
      MIN_MUSIC_UPLOAD_TIMEOUT_MS + MUSIC_UPLOAD_TIMEOUT_MS_PER_MB,
    );
  });

  it("scales with file size in megabytes", () => {
    const twoMegabytes = 2 * 1024 * 1024;
    expect(calculateMusicUploadTimeoutMs(twoMegabytes)).toBe(
      MIN_MUSIC_UPLOAD_TIMEOUT_MS + 2 * MUSIC_UPLOAD_TIMEOUT_MS_PER_MB,
    );
  });

  it("caps the timeout at the configured maximum", () => {
    expect(calculateMusicUploadTimeoutMs(100 * 1024 * 1024)).toBe(
      MAX_MUSIC_UPLOAD_TIMEOUT_MS,
    );
  });
});
