import { describe, expect, it, vi } from "vitest";
import { MusicGenerationError } from "@composer/desktop/shared/music-generation-failure";
import { AssetPathError } from "./project-asset-write";
import { StaleImportError } from "./project-service";

vi.mock("electron", () => ({}));
import {
  GENERIC_MUSIC_FAILURE_MESSAGE,
  normalizeMusicLocalError,
  STALE_PROJECT_GENERATION_MESSAGE,
  UNSAFE_LOCAL_ASSET_MESSAGE,
} from "./music-local-errors";

describe("normalizeMusicLocalError", () => {
  it("preserves safe asset path messages", () => {
    expect(
      normalizeMusicLocalError(
        new AssetPathError("Audio asset file is empty."),
      ),
    ).toEqual(new MusicGenerationError("Audio asset file is empty."));
  });

  it("preserves oversize asset messages without exposing paths", () => {
    expect(
      normalizeMusicLocalError(
        new AssetPathError("Audio asset exceeds the 50 MB limit."),
      ),
    ).toEqual(
      new MusicGenerationError("Audio asset exceeds the 50 MB limit."),
    );
  });

  it("preserves traversal and symlink safety messages", () => {
    expect(
      normalizeMusicLocalError(
        new AssetPathError("Refusing to use a symlinked asset path."),
      ),
    ).toEqual(
      new MusicGenerationError("Refusing to use a symlinked asset path."),
    );
    expect(
      normalizeMusicLocalError(
        new AssetPathError("Asset path escapes project assets directory."),
      ),
    ).toEqual(
      new MusicGenerationError("Asset path escapes project assets directory."),
    );
  });

  it("maps stale project generation to a safe message", () => {
    expect(normalizeMusicLocalError(new StaleImportError())).toEqual(
      new MusicGenerationError(STALE_PROJECT_GENERATION_MESSAGE),
    );
    expect(
      normalizeMusicLocalError(
        new StaleImportError("/Users/me/project/assets/secret.wav"),
      ),
    ).toEqual(new MusicGenerationError(STALE_PROJECT_GENERATION_MESSAGE));
  });

  it("redacts unsafe asset path messages", () => {
    expect(
      normalizeMusicLocalError(
        new AssetPathError("/Users/me/project/assets/secret.wav is missing"),
      ),
    ).toEqual(new MusicGenerationError(UNSAFE_LOCAL_ASSET_MESSAGE));
  });

  it("returns null for unrecognized errors", () => {
    expect(normalizeMusicLocalError(new Error("socket hang up"))).toBeNull();
    expect(normalizeMusicLocalError("boom")).toBeNull();
  });
});

describe("normalizeMusicLocalError constants", () => {
  it("documents the generic provider fallback separately from local errors", () => {
    expect(GENERIC_MUSIC_FAILURE_MESSAGE).toBe(
      "ElevenLabs music generation failed.",
    );
  });
});
