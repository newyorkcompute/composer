import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import path from "node:path";

import { dialog, type BrowserWindow } from "electron";

import {
  MAX_FINETUNE_COMPOSER_TOTAL_TRAINING_BYTES,
  MAX_FINETUNE_TRAINING_FILE_BYTES,
  MAX_FINETUNE_TRAINING_FILES,
} from "@composer/desktop/shared/music-finetune-constants";
import { MusicCancelledError } from "@composer/desktop/shared/music-errors";
import { MusicGenerationError } from "@composer/desktop/shared/music-generation-failure";
import {
  assertFinetuneTrainingFileBytes,
  FinetuneTrainingValidationError,
  validateFinetuneTrainingFiles,
  type FinetuneTrainingFilePayload,
} from "@composer/desktop/shared/music-finetune-training-validation";
import { mimeTypeForAudioSignature } from "@composer/desktop/shared/import-file-signatures";

export type FinetuneTrainingFile = FinetuneTrainingFilePayload;

export type PickFinetuneTrainingFilesOptions = {
  signal?: AbortSignal;
};

const TRAINING_AUDIO_EXTENSIONS = [
  "mp3",
  "wav",
  "flac",
  "ogg",
  "m4a",
  "aif",
  "aiff",
] as const;

function formatMegabytes(bytes: number): number {
  return Math.round(bytes / (1024 * 1024));
}

function throwIfCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new MusicCancelledError();
  }
}

function isSymlinkOpenError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return false;
  }
  const code = error.code;
  return code === "ELOOP" || code === "EMLINK";
}

function rethrowKnownTrainingError(error: unknown): never {
  if (
    error instanceof MusicCancelledError ||
    error instanceof MusicGenerationError ||
    error instanceof FinetuneTrainingValidationError
  ) {
    throw error;
  }
  throw error;
}

function toSafeTrainingFileError(fileName: string, fallback: string): never {
  throw new MusicGenerationError(`"${fileName}" ${fallback}`);
}

function wrapFilesystemError(error: unknown, fileName: string): never {
  if (
    error instanceof MusicCancelledError ||
    error instanceof MusicGenerationError ||
    error instanceof FinetuneTrainingValidationError
  ) {
    rethrowKnownTrainingError(error);
  }
  toSafeTrainingFileError(fileName, "could not be read for training.");
}

export async function pickFinetuneTrainingFiles(
  parent: BrowserWindow,
  options: PickFinetuneTrainingFilesOptions = {},
): Promise<FinetuneTrainingFile[] | null> {
  const result = await dialog.showOpenDialog(parent, {
    title: "Choose training audio",
    properties: ["openFile", "multiSelections"],
    filters: [
      {
        name: "Audio",
        extensions: [...TRAINING_AUDIO_EXTENSIONS],
      },
    ],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }

  if (result.filePaths.length > MAX_FINETUNE_TRAINING_FILES) {
    throw new MusicGenerationError(
      `Choose at most ${MAX_FINETUNE_TRAINING_FILES} training files.`,
    );
  }

  const seenCanonicalPaths = new Set<string>();
  const stagedFiles: FinetuneTrainingFile[] = [];
  let cumulativeBytes = 0;

  for (const selectedPath of result.filePaths) {
    throwIfCancelled(options.signal);
    const fileName = path.basename(selectedPath);

    let canonicalPath: string;
    try {
      canonicalPath = await realpath(selectedPath);
    } catch (error) {
      wrapFilesystemError(error, fileName);
    }

    if (seenCanonicalPaths.has(canonicalPath)) {
      continue;
    }

    const file = await readSecureTrainingFile(selectedPath, fileName, {
      signal: options.signal,
      validateSizeBeforeRead: (fileSize) => {
        if (fileSize > MAX_FINETUNE_TRAINING_FILE_BYTES) {
          throw new MusicGenerationError(
            `"${fileName}" exceeds the ${formatMegabytes(MAX_FINETUNE_TRAINING_FILE_BYTES)} MB per-file training limit.`,
          );
        }
        if (cumulativeBytes + fileSize > MAX_FINETUNE_COMPOSER_TOTAL_TRAINING_BYTES) {
          throw new MusicGenerationError(
            `Training audio exceeds Composer's ${formatMegabytes(MAX_FINETUNE_COMPOSER_TOTAL_TRAINING_BYTES)} MB in-memory upload limit.`,
          );
        }
        seenCanonicalPaths.add(canonicalPath);
        cumulativeBytes += fileSize;
      },
    });
    stagedFiles.push(file);
  }

  try {
    return validateFinetuneTrainingFiles(stagedFiles);
  } catch (error) {
    if (error instanceof FinetuneTrainingValidationError) {
      throw new MusicGenerationError(error.message);
    }
    throw error;
  }
}

type ReadSecureTrainingFileOptions = {
  signal?: AbortSignal;
  validateSizeBeforeRead: (fileSize: number) => void;
};

async function readSecureTrainingFile(
  selectedPath: string,
  fileName: string,
  options: ReadSecureTrainingFileOptions,
): Promise<FinetuneTrainingFile> {
  let handle;
  try {
    handle = await open(
      selectedPath,
      constants.O_RDONLY | constants.O_NOFOLLOW,
    );
  } catch (error) {
    if (isSymlinkOpenError(error)) {
      throw new MusicGenerationError(
        `"${fileName}" must be a regular file, not a symbolic link.`,
      );
    }
    wrapFilesystemError(error, fileName);
  }

  try {
    let stats;
    try {
      stats = await handle.stat();
    } catch (error) {
      wrapFilesystemError(error, fileName);
    }
    if (!stats.isFile()) {
      throw new MusicGenerationError(
        "Training audio must be regular files.",
      );
    }
    if (stats.size <= 0) {
      throw new MusicGenerationError(
        `"${fileName}" is empty or invalid.`,
      );
    }

    options.validateSizeBeforeRead(stats.size);

    const bytes = await readExactFileBytes(
      handle,
      stats.size,
      fileName,
      options.signal,
    );
    const signature = assertFinetuneTrainingFileBytes(bytes, fileName);
    return {
      fileName,
      bytes,
      signature,
      mimeType: mimeTypeForAudioSignature(signature),
    };
  } catch (error) {
    if (error instanceof FinetuneTrainingValidationError) {
      throw new MusicGenerationError(error.message);
    }
    if (
      error instanceof MusicCancelledError ||
      error instanceof MusicGenerationError
    ) {
      throw error;
    }
    wrapFilesystemError(error, fileName);
  } finally {
    await handle.close().catch(() => undefined);
  }
}

async function readExactFileBytes(
  handle: Awaited<ReturnType<typeof open>>,
  expectedSize: number,
  fileName: string,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const bytes = new Uint8Array(expectedSize);
  let offset = 0;

  while (offset < expectedSize) {
    throwIfCancelled(signal);
    let bytesRead: number | null;
    try {
      ({ bytesRead } = await handle.read(
        bytes,
        offset,
        expectedSize - offset,
        offset,
      ));
    } catch (error) {
      wrapFilesystemError(error, fileName);
    }
    if (bytesRead === null || bytesRead === 0) {
      break;
    }
    offset += bytesRead;
  }

  if (offset !== expectedSize) {
    throw new MusicGenerationError(
      `"${fileName}" could not be read completely.`,
    );
  }

  let statsAfter;
  try {
    statsAfter = await handle.stat();
  } catch (error) {
    wrapFilesystemError(error, fileName);
  }
  if (!statsAfter.isFile() || statsAfter.size !== expectedSize) {
    throw new MusicGenerationError(
      "Training audio changed while reading.",
    );
  }

  return bytes;
}
