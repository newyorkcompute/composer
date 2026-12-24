import {
  MAX_DETAILED_STREAM_WAVEFORM_SAMPLES,
  MAX_SONG_METADATA_GENRE_COUNT,
  MAX_SONG_METADATA_GENRE_LENGTH,
  MAX_SONG_METADATA_LANGUAGE_COUNT,
  MAX_SONG_METADATA_LANGUAGE_LENGTH,
} from "@composer/song/music-generation-provenance";
import { MAX_DETAILED_STREAM_WORD_TIMESTAMPS } from "./music-detailed-stream-constants";
import type { WordTimestamp } from "@composer/song/music-generation-provenance";

export type StreamSongMetadata = {
  title?: string;
  description?: string;
  genres?: string[];
  languages?: string[];
  explicit?: boolean;
};

function dedupeBoundedStrings(
  values: readonly string[],
  maxCount: number,
  maxLength: number,
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > maxLength) {
      continue;
    }
    const key = trimmed.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(trimmed);
    if (result.length >= maxCount) {
      break;
    }
  }
  return result;
}

/** First non-empty title/description wins; explicit uses last defined value. */
export function mergeStreamSongMetadata(
  existing: StreamSongMetadata | undefined,
  incoming: StreamSongMetadata,
): StreamSongMetadata {
  const genres = dedupeBoundedStrings(
    [...(existing?.genres ?? []), ...(incoming.genres ?? [])],
    MAX_SONG_METADATA_GENRE_COUNT,
    MAX_SONG_METADATA_GENRE_LENGTH,
  );
  const languages = dedupeBoundedStrings(
    [...(existing?.languages ?? []), ...(incoming.languages ?? [])],
    MAX_SONG_METADATA_LANGUAGE_COUNT,
    MAX_SONG_METADATA_LANGUAGE_LENGTH,
  );

  return {
    ...(existing?.title || incoming.title
      ? { title: existing?.title ?? incoming.title }
      : {}),
    ...(existing?.description || incoming.description
      ? { description: existing?.description ?? incoming.description }
      : {}),
    ...(genres.length > 0 ? { genres } : {}),
    ...(languages.length > 0 ? { languages } : {}),
    ...(incoming.explicit !== undefined
      ? { explicit: incoming.explicit }
      : existing?.explicit !== undefined
        ? { explicit: existing.explicit }
        : {}),
  };
}

function wordTimestampTimingKey(timestamp: WordTimestamp): string {
  return `${timestamp.startMs}:${timestamp.endMs}`;
}

function isSnapshotPayload(record: Record<string, unknown> | undefined): boolean {
  if (!record) {
    return false;
  }
  if (record.snapshot === true || record.is_snapshot === true || record.isSnapshot === true) {
    return true;
  }
  return false;
}

function mergeBoundedWordTimestamps(values: WordTimestamp[]): WordTimestamp[] {
  const byTiming = new Map<string, WordTimestamp>();
  for (const timestamp of values) {
    byTiming.set(wordTimestampTimingKey(timestamp), timestamp);
  }

  return [...byTiming.values()]
    .sort((left, right) => left.startMs - right.startMs || left.endMs - right.endMs)
    .slice(0, MAX_DETAILED_STREAM_WORD_TIMESTAMPS);
}

export function mergeStreamWordTimestamps(
  existing: WordTimestamp[] | undefined,
  incoming: WordTimestamp[],
  options?: { snapshot?: boolean },
): WordTimestamp[] {
  const snapshot = options?.snapshot ?? false;
  const merged = snapshot || !existing
    ? [...incoming]
    : [...existing, ...incoming];

  return mergeBoundedWordTimestamps(merged);
}

function isNumericPrefix(prefix: readonly number[], values: readonly number[]): boolean {
  if (prefix.length > values.length) {
    return false;
  }
  for (let index = 0; index < prefix.length; index += 1) {
    if (prefix[index] !== values[index]) {
      return false;
    }
  }
  return true;
}

export function mergeStreamWaveformVisual(
  existing: number[] | undefined,
  incoming: number[],
  options?: { snapshot?: boolean },
): number[] {
  if (options?.snapshot) {
    return incoming.length <= MAX_DETAILED_STREAM_WAVEFORM_SAMPLES
      ? incoming
      : incoming.slice(0, MAX_DETAILED_STREAM_WAVEFORM_SAMPLES);
  }

  if (!existing || existing.length === 0) {
    return incoming.length <= MAX_DETAILED_STREAM_WAVEFORM_SAMPLES
      ? incoming
      : incoming.slice(0, MAX_DETAILED_STREAM_WAVEFORM_SAMPLES);
  }

  if (isNumericPrefix(existing, incoming)) {
    return incoming.length <= MAX_DETAILED_STREAM_WAVEFORM_SAMPLES
      ? incoming
      : incoming.slice(0, MAX_DETAILED_STREAM_WAVEFORM_SAMPLES);
  }

  if (isNumericPrefix(incoming, existing)) {
    return existing.length <= MAX_DETAILED_STREAM_WAVEFORM_SAMPLES
      ? existing
      : existing.slice(0, MAX_DETAILED_STREAM_WAVEFORM_SAMPLES);
  }

  const remaining = MAX_DETAILED_STREAM_WAVEFORM_SAMPLES - existing.length;
  if (remaining <= 0) {
    return existing.slice(0, MAX_DETAILED_STREAM_WAVEFORM_SAMPLES);
  }

  const appendCount = Math.min(incoming.length, remaining);
  const merged = existing.concat(incoming.slice(0, appendCount));
  return merged.length <= MAX_DETAILED_STREAM_WAVEFORM_SAMPLES
    ? merged
    : merged.slice(0, MAX_DETAILED_STREAM_WAVEFORM_SAMPLES);
}

export function readSnapshotFlag(payload: unknown): boolean {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return false;
  }
  return isSnapshotPayload(payload as Record<string, unknown>);
}
