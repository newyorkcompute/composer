import { ImportSizeError } from "@composer/desktop/shared/import-limits";
import { MusicCancelledError, MusicGenerationError } from "@composer/ai-music/errors";
import {
  MAX_DETAILED_STREAM_BASE64_CHUNK_CHARS,
  MAX_DETAILED_STREAM_BASE64_TOTAL_CHARS,
  MAX_DETAILED_STREAM_DECODED_AUDIO_BYTES,
  MAX_DETAILED_STREAM_EVENTS,
  MAX_DETAILED_STREAM_FRAME_BYTES,
  MAX_DETAILED_STREAM_FRAMES,
  MAX_DETAILED_STREAM_JSON_CHARS,
  MAX_DETAILED_STREAM_LINE_BYTES,
  MAX_DETAILED_STREAM_LINES,
  MAX_DETAILED_STREAM_PLAN_JSON_CHARS,
  MAX_DETAILED_STREAM_SSE_EVENT_ID_LENGTH,
  MAX_DETAILED_STREAM_SSE_EVENT_IDS,
  MAX_DETAILED_STREAM_WORD_TIMESTAMPS,
} from "@composer/desktop/shared/music-detailed-stream-constants";
import {
  MAX_DETAILED_STREAM_WAVEFORM_SAMPLES,
  MAX_SONG_METADATA_DESCRIPTION_LENGTH,
  MAX_SONG_METADATA_GENRE_COUNT,
  MAX_SONG_METADATA_GENRE_LENGTH,
  MAX_SONG_METADATA_LANGUAGE_COUNT,
  MAX_SONG_METADATA_LANGUAGE_LENGTH,
  MAX_SONG_METADATA_TITLE_LENGTH,
} from "@composer/song/music-generation-provenance";
import {
  mergeStreamSongMetadata,
  mergeStreamWaveformVisual,
  mergeStreamWordTimestamps,
  readSnapshotFlag,
  type StreamSongMetadata,
} from "@composer/desktop/shared/music-detailed-stream-merge";
import { parseDetailedStreamProviderError } from "@composer/desktop/shared/music-detailed-stream-provider-error";
import { tryMapElevenLabsCompositionPlanBody } from "@composer/desktop/shared/music-composition-plan-mapping";
import type { CompositionPlan } from "@composer/song/composition-plan";
import { wordTimestampSchema } from "@composer/song/music-generation-provenance";
import type { z } from "zod";

type WordTimestamp = z.infer<typeof wordTimestampSchema>;

export type DetailedStreamRecognizedEventType =
  | "composition_plan"
  | "song_metadata"
  | "audio_chunk"
  | "word_timestamps"
  | "waveform_visual"
  | "song_id"
  | "error"
  | "completion";

export type DetailedStreamSongMetadata = StreamSongMetadata;

export type DetailedStreamAccumulatorState = {
  providerCompositionPlan?: CompositionPlan;
  songMetadata?: DetailedStreamSongMetadata;
  providerSongId?: string;
  wordTimestamps?: WordTimestamp[];
  waveformVisual?: number[];
  audioChunks: Uint8Array[];
  decodedAudioBytes: number;
  audioChunkCount: number;
  completed: boolean;
  unknownEventCount: number;
};

export type DetailedStreamAccumulator = DetailedStreamAccumulatorState & {
  finalize(): Uint8Array;
};

const BASE64_ALPHABET = /^[A-Za-z0-9+/]*={0,2}$/;
const DATA_URL_PATTERN = /^data:/i;

const EVENT_TYPE_ALIASES: Record<string, DetailedStreamRecognizedEventType> = {
  composition_plan: "composition_plan",
  compositionplan: "composition_plan",
  compositionPlan: "composition_plan",
  song_metadata: "song_metadata",
  songmetadata: "song_metadata",
  songMetadata: "song_metadata",
  audio: "audio_chunk",
  audio_chunk: "audio_chunk",
  audiochunk: "audio_chunk",
  audioChunk: "audio_chunk",
  audio_base64: "audio_chunk",
  audiobase64: "audio_chunk",
  audioBase64: "audio_chunk",
  words_timestamps: "word_timestamps",
  word_timestamps: "word_timestamps",
  wordstimestamps: "word_timestamps",
  wordTimestamps: "word_timestamps",
  waveform_visual: "waveform_visual",
  waveformvisual: "waveform_visual",
  waveformVisual: "waveform_visual",
  song_id: "song_id",
  songid: "song_id",
  songId: "song_id",
  error: "error",
  done: "completion",
  complete: "completion",
  completed: "completion",
  completion: "completion",
};

const COMPLETION_MARKERS = new Set(["[DONE]", "done", "complete", "completed"]);

export class MusicDetailedStreamParserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MusicDetailedStreamParserError";
  }
}

function toMusicParserError(error: unknown): never {
  if (error instanceof MusicCancelledError) {
    throw error;
  }
  if (error instanceof MusicGenerationError) {
    throw error;
  }
  if (error instanceof ImportSizeError) {
    throw new MusicGenerationError(error.message);
  }
  if (error instanceof MusicDetailedStreamParserError) {
    throw new MusicGenerationError(error.message);
  }
  throw new MusicGenerationError("ElevenLabs music generation failed.");
}

function assertBoundedJsonChars(value: string, limit: number): void {
  if (value.length > limit) {
    throw new MusicDetailedStreamParserError(
      "ElevenLabs returned oversized stream metadata.",
    );
  }
}

function parseJsonPayload(raw: string, maxJsonChars: number): unknown {
  assertBoundedJsonChars(raw, maxJsonChars);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new MusicDetailedStreamParserError(
      "ElevenLabs returned malformed stream metadata.",
    );
  }
  if (typeof parsed === "string") {
    assertBoundedJsonChars(parsed, maxJsonChars);
    try {
      return JSON.parse(parsed);
    } catch {
      throw new MusicDetailedStreamParserError(
        "ElevenLabs returned malformed stream metadata.",
      );
    }
  }
  return parsed;
}

function readEventTypeField(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  for (const key of ["type", "event", "message_type", "messageType"]) {
    const candidate = record[key];
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }
  return undefined;
}

function normalizeEventType(
  sseEventName: string | undefined,
  payload: unknown,
): DetailedStreamRecognizedEventType | "unknown" {
  const payloadType = readEventTypeField(payload);
  const candidates = [sseEventName, payloadType].filter(
    (value): value is string => typeof value === "string" && value.length > 0,
  );

  for (const candidate of candidates) {
    const trimmed = candidate.trim();
    if (COMPLETION_MARKERS.has(trimmed)) {
      return "completion";
    }
    const mapped = EVENT_TYPE_ALIASES[trimmed];
    if (mapped) {
      return mapped;
    }
  }

  if (typeof payload === "string" && COMPLETION_MARKERS.has(payload.trim())) {
    return "completion";
  }

  return "unknown";
}

function readStringField(
  payload: Record<string, unknown>,
  keys: readonly string[],
): string | undefined {
  for (const key of keys) {
    const value = payload[key];
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed) {
        return trimmed;
      }
    }
  }
  return undefined;
}

function readNestedRecord(
  payload: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> | undefined {
  for (const key of keys) {
    const value = payload[key];
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  }
  return undefined;
}

function sanitizeSongMetadata(
  payload: Record<string, unknown>,
): DetailedStreamSongMetadata {
  const nested =
    readNestedRecord(payload, ["song_metadata", "songMetadata", "metadata"]) ??
    payload;

  const title = readStringField(nested, ["title", "name"]);
  if (title && title.length > MAX_SONG_METADATA_TITLE_LENGTH) {
    throw new MusicDetailedStreamParserError(
      "ElevenLabs returned oversized song metadata.",
    );
  }

  const description = readStringField(nested, ["description"]);
  if (
    description &&
    description.length > MAX_SONG_METADATA_DESCRIPTION_LENGTH
  ) {
    throw new MusicDetailedStreamParserError(
      "ElevenLabs returned oversized song metadata.",
    );
  }

  const genresRaw = nested.genres ?? nested.genre;
  let genres: string[] | undefined;
  if (Array.isArray(genresRaw)) {
    if (genresRaw.length > MAX_SONG_METADATA_GENRE_COUNT) {
      throw new MusicDetailedStreamParserError(
        "ElevenLabs returned oversized song metadata.",
      );
    }
    genres = genresRaw.map((entry) => {
      if (typeof entry !== "string") {
        throw new MusicDetailedStreamParserError(
          "ElevenLabs returned invalid song metadata.",
        );
      }
      const trimmed = entry.trim();
      if (!trimmed || trimmed.length > MAX_SONG_METADATA_GENRE_LENGTH) {
        throw new MusicDetailedStreamParserError(
          "ElevenLabs returned invalid song metadata.",
        );
      }
      return trimmed;
    });
  }

  const languagesRaw = nested.languages ?? nested.language;
  let languages: string[] | undefined;
  if (Array.isArray(languagesRaw)) {
    if (languagesRaw.length > MAX_SONG_METADATA_LANGUAGE_COUNT) {
      throw new MusicDetailedStreamParserError(
        "ElevenLabs returned oversized song metadata.",
      );
    }
    languages = languagesRaw.map((entry) => {
      if (typeof entry !== "string") {
        throw new MusicDetailedStreamParserError(
          "ElevenLabs returned invalid song metadata.",
        );
      }
      const trimmed = entry.trim();
      if (!trimmed || trimmed.length > MAX_SONG_METADATA_LANGUAGE_LENGTH) {
        throw new MusicDetailedStreamParserError(
          "ElevenLabs returned invalid song metadata.",
        );
      }
      return trimmed;
    });
  } else if (typeof languagesRaw === "string" && languagesRaw.trim()) {
    const trimmed = languagesRaw.trim();
    if (trimmed.length > MAX_SONG_METADATA_LANGUAGE_LENGTH) {
      throw new MusicDetailedStreamParserError(
        "ElevenLabs returned invalid song metadata.",
      );
    }
    languages = [trimmed];
  }

  let explicit: boolean | undefined;
  if (typeof nested.explicit === "boolean") {
    explicit = nested.explicit;
  } else if (typeof nested.is_explicit === "boolean") {
    explicit = nested.is_explicit;
  } else if (typeof nested.isExplicit === "boolean") {
    explicit = nested.isExplicit;
  }

  return {
    ...(title ? { title } : {}),
    ...(description ? { description } : {}),
    ...(genres && genres.length > 0 ? { genres } : {}),
    ...(languages && languages.length > 0 ? { languages } : {}),
    ...(explicit !== undefined ? { explicit } : {}),
  };
}

function parseCompositionPlanPayload(payload: unknown): CompositionPlan {
  const record =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : undefined;
  const planBody =
    record?.composition_plan ??
    record?.compositionPlan ??
    (record && Array.isArray(record.chunks) ? record : payload);

  const serialized = JSON.stringify(planBody);
  assertBoundedJsonChars(serialized, MAX_DETAILED_STREAM_PLAN_JSON_CHARS);
  const mapped = tryMapElevenLabsCompositionPlanBody(planBody);
  if (!mapped.ok) {
    throw new MusicDetailedStreamParserError(
      "ElevenLabs returned an invalid composition plan.",
    );
  }
  return mapped.plan;
}

function decodeBase64Audio(
  encoded: string,
  options: {
    maxBase64ChunkChars?: number;
    maxDecodedAudioBytes?: number;
  } = {},
): Uint8Array {
  const maxBase64ChunkChars =
    options.maxBase64ChunkChars ?? MAX_DETAILED_STREAM_BASE64_CHUNK_CHARS;
  const maxDecodedAudioBytes =
    options.maxDecodedAudioBytes ?? MAX_DETAILED_STREAM_DECODED_AUDIO_BYTES;
  const trimmed = encoded.trim();
  if (!trimmed || DATA_URL_PATTERN.test(trimmed)) {
    throw new MusicDetailedStreamParserError(
      "ElevenLabs returned invalid stream audio.",
    );
  }
  if (trimmed.length > maxBase64ChunkChars) {
    throw new MusicDetailedStreamParserError(
      "ElevenLabs returned oversized stream audio.",
    );
  }
  if (!BASE64_ALPHABET.test(trimmed)) {
    throw new MusicDetailedStreamParserError(
      "ElevenLabs returned invalid stream audio.",
    );
  }
  const padding = trimmed.endsWith("==")
    ? 2
    : trimmed.endsWith("=")
      ? 1
      : 0;
  const decodedSize = Math.floor((trimmed.length * 3) / 4) - padding;
  if (
    decodedSize <= 0 ||
    decodedSize > maxDecodedAudioBytes
  ) {
    throw new MusicDetailedStreamParserError(
      "ElevenLabs returned invalid stream audio.",
    );
  }

  let binary: string;
  try {
    binary = atob(trimmed);
  } catch {
    throw new MusicDetailedStreamParserError(
      "ElevenLabs returned invalid stream audio.",
    );
  }
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  if (bytes.byteLength !== decodedSize) {
    throw new MusicDetailedStreamParserError(
      "ElevenLabs returned invalid stream audio.",
    );
  }
  return bytes;
}

function readAudioBase64(payload: unknown): string | undefined {
  if (typeof payload === "string") {
    return payload;
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return undefined;
  }
  const record = payload as Record<string, unknown>;
  return readStringField(record, [
    "audio",
    "audio_base64",
    "audioBase64",
    "chunk",
    "data",
  ]);
}

function parseWordTimestamps(payload: unknown): WordTimestamp[] {
  const record =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : undefined;
  const raw =
    record?.words_timestamps ??
    record?.word_timestamps ??
    record?.wordTimestamps ??
    record?.timestamps ??
    payload;
  if (!Array.isArray(raw)) {
    throw new MusicDetailedStreamParserError(
      "ElevenLabs returned invalid word timestamps.",
    );
  }
  if (raw.length > MAX_DETAILED_STREAM_WORD_TIMESTAMPS) {
    throw new MusicDetailedStreamParserError(
      "ElevenLabs returned oversized word timestamps.",
    );
  }

  const parsed: WordTimestamp[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new MusicDetailedStreamParserError(
        "ElevenLabs returned invalid word timestamps.",
      );
    }
    const item = entry as Record<string, unknown>;
    const mapped = wordTimestampSchema.parse({
      word:
        typeof item.word === "string"
          ? item.word
          : typeof item.text === "string"
            ? item.text
            : item.word,
      startMs:
        typeof item.start_ms === "number"
          ? item.start_ms
          : typeof item.startMs === "number"
            ? item.startMs
            : item.start_ms,
      endMs:
        typeof item.end_ms === "number"
          ? item.end_ms
          : typeof item.endMs === "number"
            ? item.endMs
            : item.end_ms,
    });
    parsed.push(mapped);
  }
  return parsed;
}

function parseWaveformVisual(payload: unknown): number[] {
  const record =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : undefined;
  const raw =
    record?.waveform_visual ??
    record?.waveformVisual ??
    record?.waveform ??
    payload;
  if (!Array.isArray(raw)) {
    throw new MusicDetailedStreamParserError(
      "ElevenLabs returned invalid waveform preview.",
    );
  }
  if (raw.length > MAX_DETAILED_STREAM_WAVEFORM_SAMPLES) {
    throw new MusicDetailedStreamParserError(
      "ElevenLabs returned oversized waveform preview.",
    );
  }
  const parsed: number[] = [];
  for (const entry of raw) {
    if (typeof entry !== "number" || !Number.isFinite(entry)) {
      throw new MusicDetailedStreamParserError(
        "ElevenLabs returned invalid waveform preview.",
      );
    }
    parsed.push(entry);
  }
  return parsed;
}

function parseProviderSongId(payload: unknown): string {
  if (typeof payload === "string") {
    const trimmed = payload.trim();
    if (!trimmed) {
      throw new MusicDetailedStreamParserError(
        "ElevenLabs returned an invalid song ID.",
      );
    }
    return trimmed.slice(0, 128);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new MusicDetailedStreamParserError(
      "ElevenLabs returned an invalid song ID.",
    );
  }
  const record = payload as Record<string, unknown>;
  const value = readStringField(record, ["song_id", "songId", "id"]);
  if (!value) {
    throw new MusicDetailedStreamParserError(
      "ElevenLabs returned an invalid song ID.",
    );
  }
  return value.slice(0, 128);
}

function parseProviderError(payload: unknown): never {
  const details = parseDetailedStreamProviderError(payload);
  throw new MusicGenerationError(details.message, {
    requestId: details.requestId,
    promptSuggestion: details.promptSuggestion,
    compositionPlanSuggestion: details.compositionPlanSuggestion,
  });
}

function isLikelyNdjsonObjectLine(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    return true;
  }
  if (trimmed.startsWith("\"") && trimmed.endsWith("\"")) {
    try {
      const parsed = JSON.parse(trimmed);
      return typeof parsed === "string" || (typeof parsed === "object" && parsed !== null);
    } catch {
      return false;
    }
  }
  return false;
}

function rememberSseEventId(seenEventIds: string[], eventId: string): boolean {
  const trimmed = eventId.trim().slice(0, MAX_DETAILED_STREAM_SSE_EVENT_ID_LENGTH);
  if (!trimmed) {
    return false;
  }
  if (seenEventIds.includes(trimmed)) {
    return true;
  }
  seenEventIds.push(trimmed);
  if (seenEventIds.length > MAX_DETAILED_STREAM_SSE_EVENT_IDS) {
    seenEventIds.shift();
  }
  return false;
}

type SseFrame = {
  eventName?: string;
  eventId?: string;
  dataLines: string[];
};

export type DetailedStreamLimits = {
  maxEvents?: number;
  maxBase64ChunkChars?: number;
  maxDecodedAudioBytes?: number;
  maxJsonChars?: number;
  maxLineBytes?: number;
  maxFrameBytes?: number;
};

export function createDetailedStreamAccumulator(
  limits: DetailedStreamLimits = {},
): DetailedStreamAccumulator {
  const state: DetailedStreamAccumulatorState = {
    audioChunks: [],
    decodedAudioBytes: 0,
    audioChunkCount: 0,
    completed: false,
    unknownEventCount: 0,
  };
  let totalBase64Chars = 0;
  let eventCount = 0;
  const maxEvents = limits.maxEvents ?? MAX_DETAILED_STREAM_EVENTS;
  const maxBase64ChunkChars =
    limits.maxBase64ChunkChars ?? MAX_DETAILED_STREAM_BASE64_CHUNK_CHARS;
  const maxDecodedAudioBytes =
    limits.maxDecodedAudioBytes ?? MAX_DETAILED_STREAM_DECODED_AUDIO_BYTES;
  const maxJsonChars = limits.maxJsonChars ?? MAX_DETAILED_STREAM_JSON_CHARS;
  const maxLineBytes = limits.maxLineBytes ?? MAX_DETAILED_STREAM_LINE_BYTES;
  const maxFrameBytes = limits.maxFrameBytes ?? MAX_DETAILED_STREAM_FRAME_BYTES;
  const seenEventIds: string[] = [];

  const readSongDetail = (
    type: Exclude<
      DetailedStreamRecognizedEventType,
      "audio_chunk" | "error" | "completion"
    >,
    payload: unknown,
  ): void => {
    switch (type) {
      case "composition_plan":
        state.providerCompositionPlan = parseCompositionPlanPayload(payload);
        return;
      case "song_metadata":
        if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
          throw new MusicDetailedStreamParserError(
            "ElevenLabs returned invalid song metadata.",
          );
        }
        state.songMetadata = mergeStreamSongMetadata(
          state.songMetadata,
          sanitizeSongMetadata(payload as Record<string, unknown>),
        );
        return;
      case "word_timestamps": {
        const incoming = parseWordTimestamps(payload);
        state.wordTimestamps = mergeStreamWordTimestamps(
          state.wordTimestamps,
          incoming,
          { snapshot: readSnapshotFlag(payload) },
        );
        return;
      }
      case "waveform_visual": {
        const incoming = parseWaveformVisual(payload);
        state.waveformVisual = mergeStreamWaveformVisual(
          state.waveformVisual,
          incoming,
          { snapshot: readSnapshotFlag(payload) },
        );
        return;
      }
      case "song_id":
        state.providerSongId = parseProviderSongId(payload);
        return;
    }
  };

  const handleRecognizedEvent = (
    type: DetailedStreamRecognizedEventType,
    payload: unknown,
  ): void => {
    eventCount += 1;
    if (eventCount > maxEvents) {
      throw new MusicDetailedStreamParserError(
        "ElevenLabs returned too many stream events.",
      );
    }

    switch (type) {
      case "audio_chunk": {
        const encoded = readAudioBase64(payload);
        if (!encoded) {
          throw new MusicDetailedStreamParserError(
            "ElevenLabs returned invalid stream audio.",
          );
        }
        totalBase64Chars += encoded.length;
        if (totalBase64Chars > MAX_DETAILED_STREAM_BASE64_TOTAL_CHARS) {
          throw new MusicDetailedStreamParserError(
            "ElevenLabs returned oversized stream audio.",
          );
        }
        const bytes = decodeBase64Audio(encoded, {
          maxBase64ChunkChars,
          maxDecodedAudioBytes,
        });
        const nextTotal = state.decodedAudioBytes + bytes.byteLength;
        if (nextTotal > maxDecodedAudioBytes) {
          throw new ImportSizeError(
            `Generated music exceeds the ${Math.round(
              maxDecodedAudioBytes / (1024 * 1024),
            )} MB per-file import limit.`,
          );
        }
        state.audioChunks.push(bytes);
        state.decodedAudioBytes = nextTotal;
        state.audioChunkCount += 1;
        return;
      }
      case "error":
        parseProviderError(payload);
        return;
      case "completion":
        state.completed = true;
        return;
      default:
        // The song is already paid for, so details that can't be read don't cost it.
        try {
          readSongDetail(type, payload);
        } catch {
          state.unknownEventCount += 1;
        }
    }
  };

  const handleFrame = (frame: SseFrame): void => {
    if (frame.eventId && rememberSseEventId(seenEventIds, frame.eventId)) {
      return;
    }
    if (frame.dataLines.length === 0) {
      return;
    }
    const rawData = frame.dataLines.join("\n");
    if (COMPLETION_MARKERS.has(rawData.trim())) {
      handleRecognizedEvent("completion", rawData);
      return;
    }

    let payload: unknown = rawData;
    if (rawData.startsWith("{") || rawData.startsWith("[")) {
      payload = parseJsonPayload(rawData, maxJsonChars);
    }

    const eventType = normalizeEventType(frame.eventName, payload);
    if (eventType === "unknown") {
      state.unknownEventCount += 1;
      return;
    }
    handleRecognizedEvent(eventType, payload);
  };

  const handleNdjsonLine = (line: string): void => {
    const payload = parseJsonPayload(line, maxJsonChars);
    const eventType = normalizeEventType(undefined, payload);
    if (eventType === "unknown") {
      state.unknownEventCount += 1;
      return;
    }
    handleRecognizedEvent(eventType, payload);
  };

  let lineBuffer = "";
  const decoder = new TextDecoder();
  let lineCount = 0;
  let frameCount = 0;
  let currentFrame: SseFrame = { dataLines: [] };
  let currentFrameBytes = 0;
  let cancelled = false;

  const resetFrame = () => {
    currentFrame = { dataLines: [] };
    currentFrameBytes = 0;
  };

  const assertPartialLineWithinBounds = (): void => {
    if (Buffer.byteLength(lineBuffer, "utf8") > maxLineBytes) {
      throw new MusicDetailedStreamParserError(
        "ElevenLabs returned an oversized stream line.",
      );
    }
  };

  const processLine = (line: string, isFinal: boolean): void => {
    lineCount += 1;
    if (lineCount > MAX_DETAILED_STREAM_LINES) {
      throw new MusicDetailedStreamParserError(
        "ElevenLabs returned an oversized stream.",
      );
    }
    const lineByteLength = Buffer.byteLength(line, "utf8");
    if (lineByteLength > maxLineBytes) {
      throw new MusicDetailedStreamParserError(
        "ElevenLabs returned an oversized stream line.",
      );
    }

    if (!isFinal && line === "" && currentFrame.dataLines.length === 0) {
      return;
    }

    if (line === "") {
      if (currentFrame.dataLines.length > 0 || currentFrame.eventName || currentFrame.eventId) {
        frameCount += 1;
        if (frameCount > MAX_DETAILED_STREAM_FRAMES) {
          throw new MusicDetailedStreamParserError(
            "ElevenLabs returned too many stream frames.",
          );
        }
        handleFrame(currentFrame);
        resetFrame();
      }
      return;
    }

    if (COMPLETION_MARKERS.has(line.trim())) {
      handleRecognizedEvent("completion", line);
      return;
    }

    if (
      currentFrame.dataLines.length === 0 &&
      !currentFrame.eventName &&
      !currentFrame.eventId &&
      isLikelyNdjsonObjectLine(line)
    ) {
      handleNdjsonLine(line);
      return;
    }

    if (line.startsWith(":")) {
      return;
    }

    const colonIndex = line.indexOf(":");
    const field = colonIndex === -1 ? line : line.slice(0, colonIndex);
    const value =
      colonIndex === -1
        ? ""
        : line.slice(colonIndex + 1).replace(/^\s/, "");

    currentFrameBytes += lineByteLength;
    if (currentFrameBytes > maxFrameBytes) {
      throw new MusicDetailedStreamParserError(
        "ElevenLabs returned an oversized stream frame.",
      );
    }

    if (field === "event") {
      currentFrame.eventName = value;
      return;
    }
    if (field === "id") {
      currentFrame.eventId = value.slice(0, MAX_DETAILED_STREAM_SSE_EVENT_ID_LENGTH);
      return;
    }
    if (field === "retry") {
      return;
    }
    if (field === "data") {
      currentFrame.dataLines.push(value);
      return;
    }
  };

  const feed = (chunk: Uint8Array): void => {
    if (cancelled || chunk.byteLength === 0) {
      return;
    }
    const text = decoder.decode(chunk, { stream: true });
    lineBuffer += text;

    while (true) {
      const newlineIndex = lineBuffer.indexOf("\n");
      if (newlineIndex === -1) {
        break;
      }
      let line = lineBuffer.slice(0, newlineIndex);
      lineBuffer = lineBuffer.slice(newlineIndex + 1);
      if (line.endsWith("\r")) {
        line = line.slice(0, -1);
      }
      processLine(line, false);
    }

    assertPartialLineWithinBounds();
  };

  const cancel = (): void => {
    cancelled = true;
  };

  const finish = (): void => {
    const trailing = decoder.decode();
    if (trailing) {
      lineBuffer += trailing;
      assertPartialLineWithinBounds();
    }
    if (lineBuffer.length > 0) {
      processLine(lineBuffer, true);
      lineBuffer = "";
    }
    if (currentFrame.dataLines.length > 0 || currentFrame.eventName || currentFrame.eventId) {
      frameCount += 1;
      if (frameCount > MAX_DETAILED_STREAM_FRAMES) {
        throw new MusicDetailedStreamParserError(
          "ElevenLabs returned too many stream frames.",
        );
      }
      handleFrame(currentFrame);
      resetFrame();
    }
    if (!state.completed) {
      throw new MusicDetailedStreamParserError(
        "ElevenLabs music stream ended before completion.",
      );
    }
    if (state.decodedAudioBytes === 0) {
      throw new ImportSizeError("Import file is empty or invalid.");
    }
  };

  const finalize = (): Uint8Array => {
    const merged = new Uint8Array(state.decodedAudioBytes);
    let offset = 0;
    for (const chunk of state.audioChunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return merged;
  };

  return Object.assign(state, {
    feed,
    cancel,
    finish,
    finalize,
  });
}

export type DetailedStreamAccumulatorWithFeed = DetailedStreamAccumulator & {
  feed(chunk: Uint8Array): void;
  cancel(): void;
  finish(): void;
};

export function createDetailedStreamAccumulatorWithFeed(
  limits?: DetailedStreamLimits,
): DetailedStreamAccumulatorWithFeed {
  return createDetailedStreamAccumulator(limits) as DetailedStreamAccumulatorWithFeed;
}

export async function consumeDetailedMusicStream(
  stream: ReadableStream<Uint8Array>,
  options?: {
    signal?: AbortSignal;
    externalSignal?: AbortSignal;
    onEvent?: (state: DetailedStreamAccumulatorState) => void;
  },
): Promise<DetailedStreamAccumulator> {
  const accumulator = createDetailedStreamAccumulatorWithFeed();
  const reader = stream.getReader();
  const signal = options?.signal;
  const externalSignal = options?.externalSignal ?? signal;

  const throwIfAborted = () => {
    if (externalSignal?.aborted) {
      throw new MusicCancelledError();
    }
    if (signal?.aborted) {
      throw new MusicGenerationError("ElevenLabs music generation timed out.");
    }
  };

  const abortReader = () => {
    accumulator.cancel();
    void reader.cancel().catch(() => {});
  };
  signal?.addEventListener("abort", abortReader, { once: true });
  externalSignal?.addEventListener("abort", abortReader, { once: true });

  const notifyEvent = () => {
    if (!options?.onEvent) {
      return;
    }
    try {
      options.onEvent(accumulator);
    } catch (callbackError) {
      abortReader();
      throw callbackError;
    }
  };

  try {
    while (true) {
      throwIfAborted();
      let done: boolean;
      let value: Uint8Array | undefined;
      try {
        ({ done, value } = await reader.read());
      } catch (readError) {
        throwIfAborted();
        throw toMusicParserError(readError);
      }
      if (done) {
        break;
      }
      if (!value || value.byteLength === 0) {
        continue;
      }
      try {
        accumulator.feed(value);
      } catch (feedError) {
        abortReader();
        throw toMusicParserError(feedError);
      }
      notifyEvent();
    }
  } finally {
    signal?.removeEventListener("abort", abortReader);
    externalSignal?.removeEventListener("abort", abortReader);
    reader.releaseLock();
  }

  throwIfAborted();
  try {
    accumulator.finish();
  } catch (finishError) {
    abortReader();
    throw toMusicParserError(finishError);
  }
  notifyEvent();
  return accumulator;
}

export function mergeDetailedStreamProviderSongId(input: {
  headerSongId?: string;
  streamSongId?: string;
}): {
  providerSongId?: string;
  streamProviderSongId?: string;
  providerSongIdConflict: boolean;
} {
  const headerSongId = input.headerSongId?.trim();
  const streamSongId = input.streamSongId?.trim();
  if (headerSongId && streamSongId && headerSongId !== streamSongId) {
    return {
      providerSongId: headerSongId,
      streamProviderSongId: streamSongId,
      providerSongIdConflict: true,
    };
  }
  return {
    providerSongId: headerSongId ?? streamSongId,
    ...(streamSongId ? { streamProviderSongId: streamSongId } : {}),
    providerSongIdConflict: false,
  };
}

export function encodeSseFrame(input: {
  event?: string;
  data: string;
  id?: string;
}): string {
  const lines = [];
  if (input.id) {
    lines.push(`id: ${input.id}`);
  }
  if (input.event) {
    lines.push(`event: ${input.event}`);
  }
  for (const dataLine of input.data.split("\n")) {
    lines.push(`data: ${dataLine}`);
  }
  lines.push("", "");
  return lines.join("\n");
}

export function encodeNdjsonEvent(payload: unknown): string {
  return `${JSON.stringify(payload)}\n`;
}
