import { addAbortSignal } from "node:stream";
import { crc32 } from "node:zlib";

import yauzl from "yauzl";

import { throwIfMusicCancelled } from "./elevenlabs-request";
import {
  MAX_STEM_BYTES,
  MAX_STEM_COMPRESSION_RATIO,
  MAX_STEM_COUNT,
  MAX_STEM_LABEL_LENGTH,
  MAX_STEM_ZIP_BYTES,
  MAX_STEMS_TOTAL_BYTES,
} from "./elevenlabs-stem-limits";
import { MusicGenerationError } from "./errors";

const STEM_FILE_NAME = /^.+\.(mp3|wav|flac|ogg|m4a|aiff|aif)$/i;

export type ElevenLabsStem = {
  /** What it holds, such as "vocals". */
  label: string;
  bytes: Uint8Array;
  fileName: string;
};

/** yauzl itself refuses absolute paths and "..", and turns backslashes into slashes. */
function readFileName(entry: yauzl.Entry): string {
  const name = entry.fileName.normalize("NFC").trim();
  if (/[/:]/.test(name)) {
    throw new MusicGenerationError("Stem archive entry must not contain nested paths.");
  }
  if (!STEM_FILE_NAME.test(name)) {
    throw new MusicGenerationError("Stem archive contains an unsupported audio file type.");
  }
  return name;
}

function readLabel(fileName: string, seen: Set<string>): string {
  const label = fileName
    .slice(0, fileName.lastIndexOf("."))
    .replace(/[^\w\s.-]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_STEM_LABEL_LENGTH);
  if (!label) {
    throw new MusicGenerationError("Stem archive entry has an invalid name.");
  }
  let unique = label;
  for (let suffix = 2; seen.has(unique.toLowerCase()); suffix += 1) {
    unique = `${label.slice(0, MAX_STEM_LABEL_LENGTH - 3)} ${suffix}`;
  }
  seen.add(unique.toLowerCase());
  return unique;
}

function assertSafeSize({ compressedSize, uncompressedSize }: yauzl.Entry): void {
  if (uncompressedSize <= 0) {
    throw new MusicGenerationError("Stem archive entry is empty.");
  }
  if (uncompressedSize > MAX_STEM_BYTES) {
    throw new MusicGenerationError("Stem archive entry is too large.");
  }
  if (uncompressedSize > compressedSize * MAX_STEM_COMPRESSION_RATIO) {
    throw new MusicGenerationError("Stem archive entry exceeds the allowed compression ratio.");
  }
}

async function readEntry(
  zipfile: yauzl.ZipFile,
  entry: yauzl.Entry,
  signal: AbortSignal | undefined,
): Promise<Uint8Array> {
  const stream = await zipfile.openReadStreamPromise(entry);
  if (signal) addAbortSignal(signal, stream);
  const chunks: Buffer[] = [];
  // yauzl checks that the entry is as long as it says, which assertSafeSize limits.
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  const bytes = new Uint8Array(Buffer.concat(chunks));
  if (crc32(bytes) !== entry.crc32) {
    throw new MusicGenerationError("Stem archive entry failed CRC validation.");
  }
  return bytes;
}

async function readStems(
  zipfile: yauzl.ZipFile,
  signal: AbortSignal | undefined,
): Promise<ElevenLabsStem[]> {
  const entries = new Map<string, { entry: yauzl.Entry; fileName: string }>();
  let totalBytes = 0;
  for await (const entry of zipfile.eachEntry()) {
    throwIfMusicCancelled(signal);
    if (entry.isEncrypted()) {
      throw new MusicGenerationError("Encrypted stem archive entries are not supported.");
    }
    if (entries.size >= MAX_STEM_COUNT) {
      throw new MusicGenerationError("Stem archive contains too many entries.");
    }
    const fileName = readFileName(entry);
    if (entries.has(fileName.toLowerCase())) {
      throw new MusicGenerationError("Stem archive contains duplicate entry names.");
    }
    assertSafeSize(entry);
    totalBytes += entry.uncompressedSize;
    if (totalBytes > MAX_STEMS_TOTAL_BYTES) {
      throw new MusicGenerationError("Stem archive exceeds the total uncompressed size limit.");
    }
    entries.set(fileName.toLowerCase(), { entry, fileName });
  }
  if (entries.size === 0) {
    throw new MusicGenerationError("Stem archive contains no supported audio files.");
  }

  const seenLabels = new Set<string>();
  const stems: ElevenLabsStem[] = [];
  for (const { entry, fileName } of entries.values()) {
    const bytes = await readEntry(zipfile, entry, signal);
    stems.push({ label: readLabel(fileName, seenLabels), bytes, fileName });
  }
  return stems;
}

/** Reads the ZIP that ElevenLabs returns, without trusting what is in it. */
export async function readStemZip(
  zipBytes: Uint8Array,
  signal?: AbortSignal,
): Promise<ElevenLabsStem[]> {
  throwIfMusicCancelled(signal);
  if (zipBytes.byteLength > MAX_STEM_ZIP_BYTES) {
    throw new MusicGenerationError("Stem archive exceeds the compressed size limit.");
  }
  try {
    const zipfile = await yauzl.fromBufferPromise(Buffer.from(zipBytes), {
      lazyEntries: true,
      validateEntrySizes: true,
      autoClose: false,
    });
    try {
      const stems = await readStems(zipfile, signal);
      throwIfMusicCancelled(signal);
      return stems;
    } finally {
      zipfile.close();
    }
  } catch (error) {
    throwIfMusicCancelled(signal);
    if (error instanceof MusicGenerationError) throw error;
    throw new MusicGenerationError("Stem archive is malformed.");
  }
}
