import { describe, expect, it } from "vitest";
import {
  assertImportBatchSize,
  assertImportFileSize,
  assertDeclaredFileSizeMatches,
  ImportSizeError,
  MAX_IMPORT_BATCH_BYTES,
  MAX_IMPORT_FILE_BYTES,
  sumFileSizes,
} from "./import-limits";

describe("assertImportFileSize", () => {
  it("accepts files within the per-file limit", () => {
    expect(() => assertImportFileSize(1024, "vocal.wav")).not.toThrow();
  });

  it("rejects empty files", () => {
    expect(() => assertImportFileSize(0, "empty.wav")).toThrow(ImportSizeError);
    expect(() => assertImportFileSize(0, "empty.wav")).toThrow(
      /empty or invalid/i,
    );
  });

  it("rejects files above the per-file limit with a clear message", () => {
    expect(() =>
      assertImportFileSize(MAX_IMPORT_FILE_BYTES + 1, "huge.wav"),
    ).toThrow(ImportSizeError);
    expect(() =>
      assertImportFileSize(MAX_IMPORT_FILE_BYTES + 1, "huge.wav"),
    ).toThrow(/per-file import limit/i);
    expect(() =>
      assertImportFileSize(MAX_IMPORT_FILE_BYTES + 1, "huge.wav"),
    ).toThrow(/huge\.wav/);
  });
});

describe("assertImportBatchSize", () => {
  it("accepts batches within the total limit", () => {
    expect(() => assertImportBatchSize(1024, 2)).not.toThrow();
  });

  it("rejects batches above the total limit", () => {
    expect(() =>
      assertImportBatchSize(MAX_IMPORT_BATCH_BYTES + 1, 3),
    ).toThrow(ImportSizeError);
    expect(() =>
      assertImportBatchSize(MAX_IMPORT_BATCH_BYTES + 1, 3),
    ).toThrow(/batch import limit/i);
  });
});

describe("sumFileSizes", () => {
  it("sums declared file sizes", () => {
    expect(sumFileSizes([{ size: 10 }, { size: 20 }])).toBe(30);
  });
});

describe("assertDeclaredFileSizeMatches", () => {
  it("accepts matching declared and actual sizes", () => {
    expect(() => assertDeclaredFileSizeMatches(1024, 1024, "vocal.wav")).not.toThrow();
  });

  it("rejects mismatched declared and actual sizes", () => {
    expect(() => assertDeclaredFileSizeMatches(10, 20, "lying.wav")).toThrow(
      ImportSizeError,
    );
  });
});
