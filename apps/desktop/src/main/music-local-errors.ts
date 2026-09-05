import { MusicGenerationError } from "@composer/desktop/shared/music-generation-failure";
import { AssetPathError } from "./project-asset-write";

export const STALE_PROJECT_GENERATION_MESSAGE =
  "Import was cancelled because the project changed.";

export const GENERIC_MUSIC_FAILURE_MESSAGE =
  "ElevenLabs music generation failed.";

export const UNSAFE_LOCAL_ASSET_MESSAGE =
  "The audio asset could not be read safely.";

const SAFE_ASSET_PATH_MESSAGES = new Set([
  "Audio asset path must stay inside the project assets directory.",
  "Asset path escapes project assets directory.",
  "Refusing to use a symlinked or invalid project assets directory.",
  "Refusing to use a symlinked asset path.",
  "Audio asset path is not a regular file.",
  "Audio asset file is empty.",
  "Audio asset read ended unexpectedly.",
]);

const ASSET_SIZE_LIMIT_MESSAGE =
  /^Audio asset exceeds the \d+ MB limit\.$/;

function isStaleImportError(error: unknown): boolean {
  return error instanceof Error && error.name === "StaleImportError";
}

function safeAssetPathMessage(message: string): string | null {
  if (SAFE_ASSET_PATH_MESSAGES.has(message)) {
    return message;
  }
  if (ASSET_SIZE_LIMIT_MESSAGE.test(message)) {
    return message;
  }
  return null;
}

export function normalizeMusicLocalError(
  error: unknown,
): MusicGenerationError | null {
  if (error instanceof AssetPathError) {
    return new MusicGenerationError(
      safeAssetPathMessage(error.message) ?? UNSAFE_LOCAL_ASSET_MESSAGE,
    );
  }
  if (isStaleImportError(error)) {
    return new MusicGenerationError(STALE_PROJECT_GENERATION_MESSAGE);
  }
  return null;
}
