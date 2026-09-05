import {
  MAX_FINETUNE_COMPOSER_TOTAL_TRAINING_BYTES,
  MAX_FINETUNE_TRAINING_FILE_BYTES,
  MAX_FINETUNE_TRAINING_FILES,
  MIN_FINETUNE_TRAINING_FILES,
} from "./music-finetune-constants";
import {
  assertSupportedAudioBytes,
  ImportSignatureError,
  mimeTypeForAudioSignature,
  type SupportedAudioSignature,
} from "./import-file-signatures";

export type FinetuneTrainingFilePayload = {
  fileName: string;
  bytes: Uint8Array;
  signature: SupportedAudioSignature;
  mimeType: string;
};

export class FinetuneTrainingValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FinetuneTrainingValidationError";
  }
}

function formatMegabytes(bytes: number): number {
  return Math.round(bytes / (1024 * 1024));
}

export function assertFinetuneTrainingFileBytes(
  bytes: Uint8Array,
  fileName: string,
): SupportedAudioSignature {
  if (!Number.isFinite(bytes.byteLength) || bytes.byteLength <= 0) {
    throw new FinetuneTrainingValidationError(
      `"${fileName}" is empty or invalid.`,
    );
  }
  if (bytes.byteLength > MAX_FINETUNE_TRAINING_FILE_BYTES) {
    throw new FinetuneTrainingValidationError(
      `"${fileName}" exceeds the ${formatMegabytes(MAX_FINETUNE_TRAINING_FILE_BYTES)} MB per-file training limit.`,
    );
  }

  try {
    return assertSupportedAudioBytes(bytes, fileName);
  } catch (error) {
    if (error instanceof ImportSignatureError) {
      throw new FinetuneTrainingValidationError(error.message);
    }
    throw error;
  }
}

export function validateFinetuneTrainingFiles(
  files: readonly FinetuneTrainingFilePayload[],
): FinetuneTrainingFilePayload[] {
  if (files.length < MIN_FINETUNE_TRAINING_FILES) {
    throw new FinetuneTrainingValidationError(
      `Choose at least ${MIN_FINETUNE_TRAINING_FILES} training file.`,
    );
  }
  if (files.length > MAX_FINETUNE_TRAINING_FILES) {
    throw new FinetuneTrainingValidationError(
      `Choose at most ${MAX_FINETUNE_TRAINING_FILES} training files.`,
    );
  }

  let totalBytes = 0;
  const validated: FinetuneTrainingFilePayload[] = [];

  for (const file of files) {
    const signature = assertFinetuneTrainingFileBytes(file.bytes, file.fileName);
    totalBytes += file.bytes.byteLength;
    if (totalBytes > MAX_FINETUNE_COMPOSER_TOTAL_TRAINING_BYTES) {
      throw new FinetuneTrainingValidationError(
        `Training audio exceeds Composer's ${formatMegabytes(MAX_FINETUNE_COMPOSER_TOTAL_TRAINING_BYTES)} MB in-memory upload limit.`,
      );
    }
    validated.push({
      fileName: file.fileName,
      bytes: file.bytes,
      signature,
      mimeType: mimeTypeForAudioSignature(signature),
    });
  }

  return validated;
}
