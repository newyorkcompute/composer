import { describe, expect, it } from "vitest";

import {
  MAX_FINETUNE_TRAINING_FILE_BYTES,
  MAX_FINETUNE_TRAINING_FILES,
} from "./music-finetune-constants";
import {
  assertFinetuneTrainingFileBytes,
  FinetuneTrainingValidationError,
  validateFinetuneTrainingFiles,
} from "./music-finetune-training-validation";

const MP3_BYTES = Uint8Array.from([
  0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0x00, 0x00,
]);

describe("music-finetune-training-validation", () => {
  it("rejects empty and oversize files using finetune limits", () => {
    expect(() => assertFinetuneTrainingFileBytes(new Uint8Array(), "empty.mp3"))
      .toThrow(FinetuneTrainingValidationError);

    const oversize = new Uint8Array(MAX_FINETUNE_TRAINING_FILE_BYTES + 1);
    expect(() => assertFinetuneTrainingFileBytes(oversize, "big.mp3")).toThrow(
      /30 MB/,
    );
  });

  it("rejects zero files and enforces composer total-byte cap", () => {
    expect(() => validateFinetuneTrainingFiles([])).toThrow(/at least 1/);

    const perFileBytes = MAX_FINETUNE_TRAINING_FILE_BYTES - 1;
    const files = Array.from({ length: 9 }, (_, index) => ({
      fileName: `track-${index}.mp3`,
      bytes: new Uint8Array(perFileBytes).fill(0xff),
      signature: "mp3" as const,
      mimeType: "audio/mpeg",
    }));
    for (const file of files) {
      file.bytes[0] = 0x49;
      file.bytes[1] = 0x44;
      file.bytes[2] = 0x33;
    }

    expect(() => validateFinetuneTrainingFiles(files)).toThrow(/256 MB/);
  });

  it("accepts bounded valid training files", () => {
    const validated = validateFinetuneTrainingFiles([
      {
        fileName: "take.mp3",
        bytes: MP3_BYTES,
        signature: "mp3",
        mimeType: "audio/mpeg",
      },
    ]);
    expect(validated).toHaveLength(1);
    expect(validated[0]?.mimeType).toBe("audio/mpeg");
  });

  it("rejects more than fifty files", () => {
    const files = Array.from({ length: MAX_FINETUNE_TRAINING_FILES + 1 }, (_, index) => ({
      fileName: `track-${index}.mp3`,
      bytes: MP3_BYTES,
      signature: "mp3" as const,
      mimeType: "audio/mpeg",
    }));
    expect(() => validateFinetuneTrainingFiles(files)).toThrow(/50/);
  });
});
