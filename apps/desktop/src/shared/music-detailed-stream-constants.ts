import { MAX_IMPORT_FILE_BYTES } from "./import-limits";

/** Maximum length of provider-assigned song/request identifiers. */
export const MAX_PROVIDER_ID_LENGTH = 128;

/** Maximum word-timestamp entries per generation metadata payload. */
export const MAX_WORD_TIMESTAMP_COUNT = 500;

/** Maximum base64 characters in a single audio chunk event. */
export const MAX_DETAILED_STREAM_BASE64_CHUNK_CHARS = 8 * 1024 * 1024;

/**
 * SSE `data:` prefix plus JSON wrapping around a max-size audio chunk.
 * Line/frame/JSON bounds must clear this so a single provider audio event
 * is not rejected before the dedicated base64-chunk limit.
 */
const DETAILED_STREAM_AUDIO_ENVELOPE_BYTES = 8 * 1024;

/** Maximum bytes per SSE/NDJSON line before rejecting the stream. */
export const MAX_DETAILED_STREAM_LINE_BYTES =
  MAX_DETAILED_STREAM_BASE64_CHUNK_CHARS + DETAILED_STREAM_AUDIO_ENVELOPE_BYTES;

/** Maximum bytes per assembled SSE frame before rejecting the stream. */
export const MAX_DETAILED_STREAM_FRAME_BYTES = MAX_DETAILED_STREAM_LINE_BYTES;

/** Maximum line count while parsing one detailed music stream. */
export const MAX_DETAILED_STREAM_LINES = 100_000;

/** Maximum SSE frame count while parsing one detailed music stream. */
export const MAX_DETAILED_STREAM_FRAMES = 10_000;

/** Maximum recognized event count while parsing one detailed music stream. */
export const MAX_DETAILED_STREAM_EVENTS = 10_000;

/** Maximum JSON payload characters per event. */
export const MAX_DETAILED_STREAM_JSON_CHARS = MAX_DETAILED_STREAM_LINE_BYTES;

/** Maximum total base64 characters across all audio chunk events. */
export const MAX_DETAILED_STREAM_BASE64_TOTAL_CHARS = 72 * 1024 * 1024;

/** Maximum decoded audio bytes (matches import cap). */
export const MAX_DETAILED_STREAM_DECODED_AUDIO_BYTES = MAX_IMPORT_FILE_BYTES;

/** Maximum serialized composition plan JSON characters. */
export const MAX_DETAILED_STREAM_PLAN_JSON_CHARS = 256 * 1024;

/** Maximum waveform preview samples (4 samples/sec × 10 minutes). */
export const MAX_DETAILED_STREAM_WAVEFORM_SAMPLES = 4 * 600;

export const MAX_SONG_METADATA_TITLE_LENGTH = 200;
export const MAX_SONG_METADATA_DESCRIPTION_LENGTH = 2_000;
export const MAX_SONG_METADATA_GENRE_COUNT = 20;
export const MAX_SONG_METADATA_GENRE_LENGTH = 64;
export const MAX_SONG_METADATA_LANGUAGE_COUNT = 10;
export const MAX_SONG_METADATA_LANGUAGE_LENGTH = 32;

export const MAX_DETAILED_STREAM_WORD_TIMESTAMPS = MAX_WORD_TIMESTAMP_COUNT;

/** Maximum remembered SSE event IDs for replay deduplication. */
export const MAX_DETAILED_STREAM_SSE_EVENT_IDS = 1_000;

/** Maximum length of a single SSE event id field. */
export const MAX_DETAILED_STREAM_SSE_EVENT_ID_LENGTH = MAX_PROVIDER_ID_LENGTH;

/** Minimum decoded-byte delta before emitting another receiving-audio progress event. */
export const MUSIC_RECEIVING_AUDIO_PROGRESS_MIN_BYTES = 256 * 1024;

/** Minimum elapsed time before emitting another receiving-audio progress event. */
export const MUSIC_RECEIVING_AUDIO_PROGRESS_MIN_INTERVAL_MS = 200;
