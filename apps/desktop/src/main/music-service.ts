import {
  assertImportFileSize,
  ImportSizeError,
  MAX_IMPORT_FILE_BYTES,
} from "@composer/desktop/shared/import-limits";
import {
  musicGenerationRequestSchema,
  type MusicGenerationRequest,
} from "@composer/desktop/shared/music-generation-schema";

const MUSIC_MODEL_ID = "music_v2" as const;
const MUSIC_OUTPUT_FORMAT = "mp3_48000_192" as const;
const DEFAULT_MUSIC_TIMEOUT_SECONDS = 90;
const ELEVENLABS_MUSIC_URL = "https://api.elevenlabs.io/v1/music";

export class MusicNotConfiguredError extends Error {
  constructor() {
    super("ELEVENLABS_API_KEY is not configured");
    this.name = "MusicNotConfiguredError";
  }
}

export class MusicGenerationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MusicGenerationError";
  }
}

export type MusicServiceEnvironment = {
  ELEVENLABS_API_KEY?: string;
};

export type MusicServiceDeps = {
  env?: MusicServiceEnvironment;
  fetch?: typeof fetch;
};

class MusicProviderResponseError extends Error {
  constructor(
    readonly status: number,
    readonly promptSuggestion?: string,
  ) {
    super(`ElevenLabs returned HTTP ${status}.`);
    this.name = "MusicProviderResponseError";
  }
}

function extractPromptSuggestion(body: unknown): string | undefined {
  if (!body || typeof body !== "object") {
    return undefined;
  }

  const record = body as Record<string, unknown>;
  if (
    typeof record.prompt_suggestion === "string" &&
    record.prompt_suggestion.trim()
  ) {
    return record.prompt_suggestion.trim();
  }

  const detail = record.detail;
  if (detail && typeof detail === "object") {
    const detailRecord = detail as Record<string, unknown>;
    if (
      typeof detailRecord.prompt_suggestion === "string" &&
      detailRecord.prompt_suggestion.trim()
    ) {
      return detailRecord.prompt_suggestion.trim();
    }
  }

  return undefined;
}

function getApiKey(env: MusicServiceEnvironment | undefined): string | null {
  const apiKey = env?.ELEVENLABS_API_KEY ?? process.env.ELEVENLABS_API_KEY;
  const trimmed = apiKey?.trim();
  return trimmed ? trimmed : null;
}

function redactApiKey(message: string, apiKey: string): string {
  if (!apiKey) {
    return message;
  }
  return message.split(apiKey).join("[REDACTED]");
}

export function normalizeMusicProviderError(
  error: unknown,
  apiKey: string,
): MusicGenerationError {
  if (error instanceof MusicGenerationError) {
    return error;
  }
  if (error instanceof ImportSizeError) {
    return new MusicGenerationError(error.message);
  }
  if (error instanceof DOMException && error.name === "AbortError") {
    return new MusicGenerationError("ElevenLabs music generation timed out.");
  }
  if (error instanceof MusicProviderResponseError) {
    const statusCode = error.status;
    if (statusCode === 401 || statusCode === 403) {
      return new MusicGenerationError(
        "ElevenLabs API key is invalid or unauthorized.",
      );
    }
    if (statusCode === 422) {
      if (error.promptSuggestion) {
        return new MusicGenerationError(
          `ElevenLabs rejected the music generation request. ${error.promptSuggestion}`,
        );
      }
      return new MusicGenerationError(
        "ElevenLabs rejected the music generation request.",
      );
    }
    if (statusCode === 429) {
      return new MusicGenerationError(
        "ElevenLabs rate limit exceeded. Try again later.",
      );
    }
    return new MusicGenerationError("ElevenLabs music generation failed.");
  }
  if (error instanceof Error) {
    const message = redactApiKey(error.message, apiKey);
    if (message !== error.message) {
      return new MusicGenerationError(
        "ElevenLabs music generation failed.",
      );
    }
  }
  return new MusicGenerationError("ElevenLabs music generation failed.");
}

export async function collectMusicStream(
  stream: ReadableStream<Uint8Array>,
  maxBytes = MAX_IMPORT_FILE_BYTES,
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value || value.byteLength === 0) {
        continue;
      }

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new ImportSizeError(
          `Generated music exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB per-file import limit.`,
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  if (totalBytes === 0) {
    throw new ImportSizeError("Import file is empty or invalid.");
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  assertImportFileSize(merged.byteLength);
  return merged;
}

export async function generateMusic(
  request: MusicGenerationRequest,
  deps: MusicServiceDeps = {},
): Promise<Uint8Array> {
  const parsed = musicGenerationRequestSchema.parse(request);
  const forceInstrumental = parsed.forceInstrumental ?? true;
  const apiKey = getApiKey(deps.env);
  if (!apiKey) {
    throw new MusicNotConfiguredError();
  }

  const fetchMusic = deps.fetch ?? fetch;
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    DEFAULT_MUSIC_TIMEOUT_SECONDS * 1_000,
  );

  try {
    const response = await fetchMusic(
      `${ELEVENLABS_MUSIC_URL}?output_format=${MUSIC_OUTPUT_FORMAT}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "xi-api-key": apiKey,
        },
        body: JSON.stringify({
          prompt: parsed.prompt,
          music_length_ms: parsed.musicLengthMs,
          model_id: MUSIC_MODEL_ID,
          force_instrumental: forceInstrumental,
        }),
        signal: controller.signal,
      },
    );

    if (!response.ok) {
      let promptSuggestion: string | undefined;
      try {
        promptSuggestion = extractPromptSuggestion(await response.json());
      } catch {
        // Ignore absent or malformed provider error bodies.
      }
      throw new MusicProviderResponseError(response.status, promptSuggestion);
    }
    if (!response.body) {
      throw new MusicGenerationError(
        "ElevenLabs returned an empty music response.",
      );
    }

    return await collectMusicStream(response.body);
  } catch (error) {
    if (error instanceof MusicNotConfiguredError || error instanceof ImportSizeError) {
      throw error;
    }
    throw normalizeMusicProviderError(error, apiKey);
  } finally {
    clearTimeout(timeout);
  }
}
