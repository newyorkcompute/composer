import { describe, expect, it } from "vitest";
import {
  assertExportStemBatch,
  assertExportSongSize,
  assertImportBatchSize,
  assertImportFileSize,
  assertDeclaredFileSizeMatches,
  ExportSizeError,
  ImportSizeError,
  MAX_EXPORT_STEM_COUNT,
  MAX_EXPORT_SONG_BYTES,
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

describe("assertExportSongSize", () => {
  it("accepts exports within the size limit", () => {
    expect(() => assertExportSongSize(1024)).not.toThrow();
  });

  it("rejects empty exports", () => {
    expect(() => assertExportSongSize(0)).toThrow(ExportSizeError);
  });

  it("rejects exports above the size limit", () => {
    expect(() => assertExportSongSize(MAX_EXPORT_SONG_BYTES + 1)).toThrow(
      ExportSizeError,
    );
    expect(() => assertExportSongSize(MAX_EXPORT_SONG_BYTES + 1)).toThrow(
      /size limit/i,
    );
  });
});

describe("assertExportStemBatch", () => {
  it("accepts valid stem batches", () => {
    expect(() =>
      assertExportStemBatch([
        { fileName: "song-bass.wav", data: new Uint8Array(1024) },
        { fileName: "song-drums.wav", data: new Uint8Array(2048) },
      ]),
    ).not.toThrow();
  });

  it("rejects empty stem batches", () => {
    expect(() => assertExportStemBatch([])).toThrow(ExportSizeError);
  });

  it("rejects batches above the file count limit", () => {
    const stems = Array.from({ length: MAX_EXPORT_STEM_COUNT + 1 }, (_, index) => ({
      fileName: `song-${index}.wav`,
      data: new Uint8Array(8),
    }));
    expect(() => assertExportStemBatch(stems)).toThrow(/file limit/i);
  });

  it("rejects stems with invalid per-file sizes", () => {
    expect(() =>
      assertExportStemBatch([{ fileName: "empty.wav", data: new Uint8Array(0) }]),
    ).toThrow(ExportSizeError);
  });
});
