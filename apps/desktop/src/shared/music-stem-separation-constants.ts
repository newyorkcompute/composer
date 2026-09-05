import {
  MAX_IMPORT_BATCH_BYTES,
  MAX_IMPORT_FILE_BYTES,
} from "./import-limits";

/** ElevenLabs stem separation output format (verified live). */
export const MUSIC_STEM_SEPARATION_OUTPUT_FORMAT = "mp3_44100_128" as const;

export const ELEVENLABS_STEM_SEPARATION_URL =
  "https://api.elevenlabs.io/v1/music/stem-separation";

export const MUSIC_STEM_SEPARATION_CONFIRMATION_MESSAGE =
  "Separating stems uploads the selected source audio to ElevenLabs. Stem separation is a paid operation and may require a qualifying ElevenLabs plan tier. You must own or have rights to the source audio. The original clip stays on its track and will be muted when you Apply the preview; one Undo restores it. Set confirmCost to true after the user agrees.";

/** Maximum compressed ZIP bytes returned by the provider. */
export const MAX_STEM_ZIP_COMPRESSED_BYTES = 100 * 1024 * 1024;

/** Maximum entries accepted inside one stem ZIP. */
export const MAX_STEM_ZIP_ENTRIES = 8;

/** Maximum uncompressed bytes per stem entry. */
export const MAX_STEM_ZIP_ENTRY_UNCOMPRESSED_BYTES = MAX_IMPORT_FILE_BYTES;

/** Maximum total uncompressed bytes across all stem entries. */
export const MAX_STEM_ZIP_TOTAL_UNCOMPRESSED_BYTES = MAX_IMPORT_BATCH_BYTES;

/** Reject entries whose uncompressed/compressed ratio exceeds this factor. */
export const MAX_STEM_ZIP_COMPRESSION_RATIO = 100;

export const SUPPORTED_STEM_AUDIO_EXTENSIONS = [
  "mp3",
  "wav",
  "flac",
  "ogg",
  "m4a",
  "aiff",
  "aif",
] as const;

export type SupportedStemAudioExtension =
  (typeof SUPPORTED_STEM_AUDIO_EXTENSIONS)[number];

/** Minimum wall time for stem separation (fetch + ZIP body). */
export const MIN_STEM_SEPARATION_TIMEOUT_MS = 120_000;

/** Upper bound for stem separation wall time. */
export const MAX_STEM_SEPARATION_TIMEOUT_MS = 900_000;

/** Per-megabyte timeout buffer on top of a fixed floor. */
export const STEM_SEPARATION_TIMEOUT_MS_PER_MB = 30_000;

export const MAX_STEM_LABEL_LENGTH = 64;

export function calculateStemSeparationTimeoutMs(fileSizeBytes: number): number {
  const megabytes = Math.max(1, Math.ceil(fileSizeBytes / (1024 * 1024)));
  const scaled =
    MIN_STEM_SEPARATION_TIMEOUT_MS + megabytes * STEM_SEPARATION_TIMEOUT_MS_PER_MB;
  return Math.min(MAX_STEM_SEPARATION_TIMEOUT_MS, scaled);
}
