import { crc32 } from "node:zlib";
import type { Readable } from "node:stream";
import yauzl from "yauzl";

import { assertSupportedAudioBytes } from "@composer/desktop/shared/import-file-signatures";
import { assertImportFileSize } from "@composer/desktop/shared/import-limits";
import {
  MAX_STEM_LABEL_LENGTH,
  MAX_STEM_ZIP_COMPRESSED_BYTES,
  MAX_STEM_ZIP_COMPRESSION_RATIO,
  MAX_STEM_ZIP_ENTRIES,
  MAX_STEM_ZIP_ENTRY_UNCOMPRESSED_BYTES,
  MAX_STEM_ZIP_TOTAL_UNCOMPRESSED_BYTES,
  SUPPORTED_STEM_AUDIO_EXTENSIONS,
} from "@composer/desktop/shared/music-stem-separation-constants";
import { MusicCancelledError } from "@composer/desktop/shared/music-errors";

export class MusicStemZipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MusicStemZipError";
  }
}

export interface ExtractedStemEntry {
  stemLabel: string;
  bytes: Uint8Array;
  importName: string;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new MusicCancelledError();
  }
}

function normalizeZipEntryPath(fileName: string): string {
  return fileName.replaceAll("\\", "/").normalize("NFC").trim();
}

function hasParentTraversalSegment(path: string): boolean {
  return path.split("/").some((segment) => segment === "..");
}

function validateZipEntryPath(fileName: string): string {
  if (fileName.includes("\\")) {
    throw new MusicStemZipError(
      "Stem archive entry must not contain backslashes.",
    );
  }

  const normalized = normalizeZipEntryPath(fileName);
  if (!normalized) {
    throw new MusicStemZipError("Stem archive entry has an empty path.");
  }
  if (normalized.startsWith("/") || /^[a-zA-Z]:/.test(normalized)) {
    throw new MusicStemZipError("Stem archive entry uses an absolute path.");
  }
  if (hasParentTraversalSegment(normalized)) {
    throw new MusicStemZipError("Stem archive entry contains path traversal.");
  }
  if (normalized.includes("/")) {
    throw new MusicStemZipError("Stem archive entry must not contain nested paths.");
  }
  if (normalized.endsWith("/")) {
    throw new MusicStemZipError("Stem archive entry must be a file, not a directory.");
  }
  return normalized;
}

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  if (dot <= 0 || dot === fileName.length - 1) {
    return "";
  }
  return fileName.slice(dot + 1).toLowerCase();
}

function stemLabelFromFileName(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  const base = dot > 0 ? fileName.slice(0, dot) : fileName;
  const sanitized = base
    .replace(/[^\w\s.-]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_STEM_LABEL_LENGTH);
  if (!sanitized) {
    throw new MusicStemZipError("Stem archive entry has an invalid name.");
  }
  return sanitized;
}

function dedupeStemLabel(label: string, seen: Set<string>): string {
  let candidate = label;
  let suffix = 2;
  while (seen.has(candidate.toLowerCase())) {
    const base = label.slice(0, Math.max(1, MAX_STEM_LABEL_LENGTH - 3));
    candidate = `${base} ${suffix}`.slice(0, MAX_STEM_LABEL_LENGTH);
    suffix += 1;
  }
  seen.add(candidate.toLowerCase());
  return candidate;
}

function assertEntryCompressionRatio(
  compressedSize: number,
  uncompressedSize: number,
): void {
  if (compressedSize <= 0) {
    if (uncompressedSize > 0) {
      throw new MusicStemZipError(
        "Stem archive entry has an invalid compression header.",
      );
    }
    return;
  }
  const ratio = uncompressedSize / compressedSize;
  if (ratio > MAX_STEM_ZIP_COMPRESSION_RATIO) {
    throw new MusicStemZipError(
      "Stem archive entry exceeds the allowed compression ratio.",
    );
  }
}

function assertEntryCrc32(entry: yauzl.Entry, bytes: Uint8Array): void {
  if (entry.crc32 === undefined) {
    return;
  }
  const computed = crc32(bytes) >>> 0;
  if (computed !== entry.crc32) {
    throw new MusicStemZipError("Stem archive entry failed CRC validation.");
  }
}

function normalizeZipFailure(error: unknown): Error {
  if (error instanceof MusicStemZipError || error instanceof MusicCancelledError) {
    return error;
  }
  return new MusicStemZipError("Stem archive is malformed.");
}

function createSettlementGuard<T>(
  resolve: (value: T) => void,
  reject: (reason: unknown) => void,
): {
  readonly settled: () => boolean;
  resolveOnce: (value: T) => void;
  rejectOnce: (error: unknown) => void;
  setCleanup: (cleanup: () => void) => void;
} {
  let done = false;
  let cleanup: (() => void) | undefined;

  const runCleanup = () => {
    cleanup?.();
    cleanup = undefined;
  };

  return {
    settled: () => done,
    setCleanup: (nextCleanup) => {
      cleanup = nextCleanup;
    },
    resolveOnce: (value) => {
      if (done) {
        return;
      }
      done = true;
      runCleanup();
      resolve(value);
    },
    rejectOnce: (error) => {
      if (done) {
        return;
      }
      done = true;
      runCleanup();
      reject(normalizeZipFailure(error));
    },
  };
}

function openZipFromBuffer(buffer: Buffer): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(
      buffer,
      { lazyEntries: true, validateEntrySizes: true },
      (error, zipfile) => {
        if (error || !zipfile) {
          reject(new MusicStemZipError("Stem archive is malformed."));
          return;
        }
        resolve(zipfile);
      },
    );
  });
}

function readEntryStream(
  zipfile: yauzl.ZipFile,
  entry: yauzl.Entry,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const guard = createSettlementGuard<Uint8Array>(resolve, reject);
    let stream: Readable | undefined;

    const onAbort = () => {
      guard.rejectOnce(new MusicCancelledError());
    };

    guard.setCleanup(() => {
      signal?.removeEventListener("abort", onAbort);
      if (!stream) {
        return;
      }
      stream.removeAllListeners();
      stream.destroy();
      stream = undefined;
    });

    if (signal?.aborted) {
      guard.rejectOnce(new MusicCancelledError());
      return;
    }

    signal?.addEventListener("abort", onAbort, { once: true });

    zipfile.openReadStream(entry, (error, readStream) => {
      if (guard.settled()) {
        return;
      }
      if (error || !readStream) {
        guard.rejectOnce(
          new MusicStemZipError("Stem archive entry could not be read."),
        );
        return;
      }

      stream = readStream;
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;

      readStream.on("data", (chunk: Buffer) => {
        if (guard.settled()) {
          return;
        }
        if (signal?.aborted) {
          guard.rejectOnce(new MusicCancelledError());
          return;
        }
        totalBytes += chunk.byteLength;
        if (totalBytes > maxBytes) {
          guard.rejectOnce(
            new MusicStemZipError(
              "Stem archive entry exceeds the per-file import limit.",
            ),
          );
          return;
        }
        chunks.push(new Uint8Array(chunk));
      });

      readStream.on("error", () => {
        guard.rejectOnce(
          new MusicStemZipError("Stem archive entry could not be read."),
        );
      });

      readStream.on("end", () => {
        if (guard.settled()) {
          return;
        }
        if (signal?.aborted) {
          guard.rejectOnce(new MusicCancelledError());
          return;
        }
        if (entry.uncompressedSize > 0 && totalBytes !== entry.uncompressedSize) {
          guard.rejectOnce(
            new MusicStemZipError(
              "Stem archive entry size does not match its declared length.",
            ),
          );
          return;
        }
        if (totalBytes === 0) {
          guard.rejectOnce(new MusicStemZipError("Stem archive entry is empty."));
          return;
        }
        const merged = new Uint8Array(totalBytes);
        let offset = 0;
        for (const chunk of chunks) {
          merged.set(chunk, offset);
          offset += chunk.byteLength;
        }
        guard.resolveOnce(merged);
      });
    });
  });
}

async function collectZipEntries(
  zipfile: yauzl.ZipFile,
  signal?: AbortSignal,
): Promise<ExtractedStemEntry[]> {
  const entries: yauzl.Entry[] = [];
  const seenNames = new Set<string>();
  const seenLabels = new Set<string>();

  await new Promise<void>((resolve, reject) => {
    const guard = createSettlementGuard<void>(resolve, reject);

    const onAbort = () => {
      guard.rejectOnce(new MusicCancelledError());
    };

    const onEntry = (entry: yauzl.Entry) => {
      if (guard.settled()) {
        return;
      }
      try {
        if (signal?.aborted) {
          guard.rejectOnce(new MusicCancelledError());
          return;
        }

        if ((entry.generalPurposeBitFlag & 0x1) !== 0) {
          throw new MusicStemZipError(
            "Encrypted stem archive entries are not supported.",
          );
        }

        if (entries.length >= MAX_STEM_ZIP_ENTRIES) {
          throw new MusicStemZipError("Stem archive contains too many entries.");
        }

        const safeName = validateZipEntryPath(entry.fileName);
        const normalizedName = safeName.toLowerCase();
        if (seenNames.has(normalizedName)) {
          throw new MusicStemZipError(
            "Stem archive contains duplicate entry names.",
          );
        }
        seenNames.add(normalizedName);

        const extension = extensionOf(safeName);
        if (
          !SUPPORTED_STEM_AUDIO_EXTENSIONS.includes(
            extension as (typeof SUPPORTED_STEM_AUDIO_EXTENSIONS)[number],
          )
        ) {
          throw new MusicStemZipError(
            "Stem archive contains an unsupported audio file type.",
          );
        }

        if (entry.uncompressedSize <= 0) {
          throw new MusicStemZipError("Stem archive entry is empty.");
        }
        if (entry.uncompressedSize > MAX_STEM_ZIP_ENTRY_UNCOMPRESSED_BYTES) {
          throw new MusicStemZipError(
            "Stem archive entry exceeds the per-file import limit.",
          );
        }

        assertEntryCompressionRatio(entry.compressedSize, entry.uncompressedSize);
        entries.push(entry);
        if (!guard.settled()) {
          zipfile.readEntry();
        }
      } catch (error) {
        guard.rejectOnce(error);
      }
    };

    const onEnd = () => {
      guard.resolveOnce(undefined);
    };

    const onError = () => {
      guard.rejectOnce(new MusicStemZipError("Stem archive is malformed."));
    };

    guard.setCleanup(() => {
      signal?.removeEventListener("abort", onAbort);
      zipfile.removeListener("entry", onEntry);
      zipfile.removeListener("end", onEnd);
      zipfile.removeListener("error", onError);
    });

    zipfile.on("entry", onEntry);
    zipfile.on("end", onEnd);
    zipfile.on("error", onError);
    signal?.addEventListener("abort", onAbort, { once: true });
    zipfile.readEntry();
  });

  if (entries.length === 0) {
    throw new MusicStemZipError("Stem archive contains no supported audio files.");
  }

  let totalUncompressed = 0;
  const extracted: ExtractedStemEntry[] = [];

  for (const entry of entries) {
    throwIfAborted(signal);
    const safeName = validateZipEntryPath(entry.fileName);
    totalUncompressed += entry.uncompressedSize;
    if (totalUncompressed > MAX_STEM_ZIP_TOTAL_UNCOMPRESSED_BYTES) {
      throw new MusicStemZipError(
        "Stem archive exceeds the total uncompressed size limit.",
      );
    }

    const bytes = await readEntryStream(
      zipfile,
      entry,
      MAX_STEM_ZIP_ENTRY_UNCOMPRESSED_BYTES,
      signal,
    );
    assertEntryCrc32(entry, bytes);
    assertImportFileSize(bytes.byteLength, safeName);
    assertSupportedAudioBytes(bytes, safeName);

    const stemLabel = dedupeStemLabel(stemLabelFromFileName(safeName), seenLabels);
    extracted.push({
      stemLabel,
      bytes,
      importName: safeName,
    });
  }

  return extracted;
}

export async function extractStemZipEntries(
  zipBytes: Uint8Array,
  options?: { signal?: AbortSignal },
): Promise<ExtractedStemEntry[]> {
  const signal = options?.signal;
  throwIfAborted(signal);

  if (zipBytes.byteLength === 0) {
    throw new MusicStemZipError("Stem archive is empty.");
  }
  assertStemZipCompressedSize(zipBytes.byteLength);

  const zipfile = await openZipFromBuffer(Buffer.from(zipBytes));
  try {
    return await collectZipEntries(zipfile, signal);
  } finally {
    zipfile.close();
  }
}

export { readEntryStream as readStemZipEntryStreamForTesting };

export function assertStemZipCompressedSize(byteLength: number): void {
  if (byteLength <= 0) {
    throw new MusicStemZipError("Stem archive is empty.");
  }
  if (byteLength > MAX_STEM_ZIP_COMPRESSED_BYTES) {
    throw new MusicStemZipError("Stem archive exceeds the compressed size limit.");
  }
}
