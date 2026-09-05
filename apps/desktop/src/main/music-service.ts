import {
  assertImportFileSize,
  ImportSizeError,
  MAX_IMPORT_FILE_BYTES,
} from "@composer/desktop/shared/import-limits";
import { MusicCancelledError } from "@composer/desktop/shared/music-errors";
import {
  compositionPlanSchema,
  musicGenerationRequestSchema,
  musicPlanRequestSchema,
  type CompositionPlan,
  type MusicGenerationRequest,
  type MusicPlanRequest,
} from "@composer/desktop/shared/music-generation-schema";

const MUSIC_MODEL_ID = "music_v2" as const;
const MUSIC_OUTPUT_FORMAT = "mp3_48000_192" as const;
const DEFAULT_MUSIC_TIMEOUT_SECONDS = 90;
const DEFAULT_PLAN_TIMEOUT_SECONDS = 60;
const ELEVENLABS_MUSIC_URL = "https://api.elevenlabs.io/v1/music";
const ELEVENLABS_MUSIC_PLAN_URL = "https://api.elevenlabs.io/v1/music/plan";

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
  signal?: AbortSignal;
};

function createFetchAbortSignal(
  externalSignal: AbortSignal | undefined,
  timeoutMs: number,
): { signal: AbortSignal; dispose: () => void } {
  const timeoutController = new AbortController();
  const timeout = setTimeout(() => timeoutController.abort(), timeoutMs);
  const signals: AbortSignal[] = [timeoutController.signal];
  if (externalSignal) {
    signals.push(externalSignal);
  }
  return {
    signal: AbortSignal.any(signals),
    dispose: () => clearTimeout(timeout),
  };
}

function throwMusicFetchError(
  error: unknown,
  externalSignal: AbortSignal | undefined,
  apiKey: string,
): never {
  if (externalSignal?.aborted) {
    throw new MusicCancelledError();
  }
  if (error instanceof DOMException && error.name === "AbortError") {
    throw new MusicGenerationError("ElevenLabs music generation timed out.");
  }
  throw normalizeMusicProviderError(error, apiKey);
}

class MusicProviderResponseError extends Error {
  constructor(
    readonly status: number,
    readonly promptSuggestion?: string,
    readonly hasCompositionPlanSuggestion = false,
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

function hasCompositionPlanSuggestion(body: unknown): boolean {
  if (!body || typeof body !== "object") {
    return false;
  }

  const record = body as Record<string, unknown>;
  if (record.composition_plan_suggestion !== undefined) {
    return true;
  }

  const detail = record.detail;
  if (detail && typeof detail === "object") {
    const detailRecord = detail as Record<string, unknown>;
    return detailRecord.composition_plan_suggestion !== undefined;
  }

  return false;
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
      if (error.hasCompositionPlanSuggestion) {
        if (error.promptSuggestion) {
          return new MusicGenerationError(
            `ElevenLabs rejected the composition plan. ${error.promptSuggestion}`,
          );
        }
        return new MusicGenerationError(
          "ElevenLabs rejected the composition plan.",
        );
      }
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

function throwIfMusicCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new MusicCancelledError();
  }
}

export async function collectMusicStream(
  stream: ReadableStream<Uint8Array>,
  maxBytes = MAX_IMPORT_FILE_BYTES,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      throwIfMusicCancelled(signal);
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

  throwIfMusicCancelled(signal);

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

type ElevenLabsCompositionPlanChunk = {
  text?: unknown;
  duration_ms?: unknown;
  positive_styles?: unknown;
  negative_styles?: unknown;
  context_adherence?: unknown;
};

type ElevenLabsCompositionPlanResponse = {
  chunks?: unknown;
};

function mapCompositionPlanResponse(body: unknown): CompositionPlan {
  if (!body || typeof body !== "object") {
    throw new MusicGenerationError(
      "ElevenLabs returned an invalid composition plan.",
    );
  }

  const record = body as ElevenLabsCompositionPlanResponse;
  if (!Array.isArray(record.chunks)) {
    throw new MusicGenerationError(
      "ElevenLabs returned an invalid composition plan.",
    );
  }

  const mapped = {
    chunks: record.chunks.map((chunk) => {
      if (!chunk || typeof chunk !== "object") {
        throw new MusicGenerationError(
          "ElevenLabs returned an invalid composition plan.",
        );
      }

      const chunkRecord = chunk as ElevenLabsCompositionPlanChunk;
      return {
        text: chunkRecord.text,
        durationMs: chunkRecord.duration_ms,
        positiveStyles: chunkRecord.positive_styles,
        negativeStyles: chunkRecord.negative_styles ?? [],
        contextAdherence: chunkRecord.context_adherence,
      };
    }),
  };

  try {
    return compositionPlanSchema.parse(mapped);
  } catch {
    throw new MusicGenerationError(
      "ElevenLabs returned an invalid composition plan.",
    );
  }
}

function toElevenLabsCompositionPlan(plan: CompositionPlan) {
  return {
    chunks: plan.chunks.map((chunk) => ({
      text: chunk.text,
      duration_ms: chunk.durationMs,
      positive_styles: chunk.positiveStyles,
      negative_styles: chunk.negativeStyles,
      ...(chunk.contextAdherence
        ? { context_adherence: chunk.contextAdherence }
        : {}),
    })),
  };
}

export async function draftCompositionPlan(
  request: MusicPlanRequest,
  deps: MusicServiceDeps = {},
): Promise<CompositionPlan> {
  const parsed = musicPlanRequestSchema.parse(request);
  const apiKey = getApiKey(deps.env);
  if (!apiKey) {
    throw new MusicNotConfiguredError();
  }
  if (deps.signal?.aborted) {
    throw new MusicCancelledError();
  }

  const fetchMusic = deps.fetch ?? fetch;
  const { signal, dispose } = createFetchAbortSignal(
    deps.signal,
    DEFAULT_PLAN_TIMEOUT_SECONDS * 1_000,
  );

  try {
    const response = await fetchMusic(ELEVENLABS_MUSIC_PLAN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "xi-api-key": apiKey,
      },
      body: JSON.stringify({
        prompt: parsed.prompt,
        music_length_ms: parsed.musicLengthMs,
        model_id: MUSIC_MODEL_ID,
      }),
      signal,
    });

    if (!response.ok) {
      let promptSuggestion: string | undefined;
      let compositionPlanSuggestion = false;
      try {
        const errorBody = await response.json();
        promptSuggestion = extractPromptSuggestion(errorBody);
        compositionPlanSuggestion = hasCompositionPlanSuggestion(errorBody);
      } catch {
        // Ignore absent or malformed provider error bodies.
      }
      throw new MusicProviderResponseError(
        response.status,
        promptSuggestion,
        compositionPlanSuggestion,
      );
    }

    let responseBody: unknown;
    try {
      responseBody = await response.json();
    } catch {
      throw new MusicGenerationError(
        "ElevenLabs returned an invalid composition plan.",
      );
    }

    return mapCompositionPlanResponse(responseBody);
  } catch (error) {
    if (
      error instanceof MusicNotConfiguredError ||
      error instanceof MusicGenerationError ||
      error instanceof MusicCancelledError
    ) {
      throw error;
    }
    throwMusicFetchError(error, deps.signal, apiKey);
  } finally {
    dispose();
  }
}

export async function generateMusic(
  request: MusicGenerationRequest,
  deps: MusicServiceDeps = {},
): Promise<Uint8Array> {
  const parsed = musicGenerationRequestSchema.parse(request);
  const apiKey = getApiKey(deps.env);
  if (!apiKey) {
    throw new MusicNotConfiguredError();
  }
  if (deps.signal?.aborted) {
    throw new MusicCancelledError();
  }

  const fetchMusic = deps.fetch ?? fetch;
  const { signal, dispose } = createFetchAbortSignal(
    deps.signal,
    DEFAULT_MUSIC_TIMEOUT_SECONDS * 1_000,
  );

  const requestBody =
    "compositionPlan" in parsed
      ? {
          composition_plan: toElevenLabsCompositionPlan(parsed.compositionPlan),
          model_id: MUSIC_MODEL_ID,
        }
      : {
          prompt: parsed.prompt,
          music_length_ms: parsed.musicLengthMs,
          model_id: MUSIC_MODEL_ID,
          force_instrumental: parsed.forceInstrumental ?? true,
        };

  try {
    const response = await fetchMusic(
      `${ELEVENLABS_MUSIC_URL}?output_format=${MUSIC_OUTPUT_FORMAT}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "xi-api-key": apiKey,
        },
        body: JSON.stringify(requestBody),
        signal,
      },
    );

    if (!response.ok) {
      let promptSuggestion: string | undefined;
      let compositionPlanSuggestion = false;
      try {
        const errorBody = await response.json();
        promptSuggestion = extractPromptSuggestion(errorBody);
        compositionPlanSuggestion = hasCompositionPlanSuggestion(errorBody);
      } catch {
        // Ignore absent or malformed provider error bodies.
      }
      throw new MusicProviderResponseError(
        response.status,
        promptSuggestion,
        compositionPlanSuggestion,
      );
    }
    if (!response.body) {
      throw new MusicGenerationError(
        "ElevenLabs returned an empty music response.",
      );
    }

    return await collectMusicStream(response.body, MAX_IMPORT_FILE_BYTES, deps.signal);
  } catch (error) {
    if (
      error instanceof MusicNotConfiguredError ||
      error instanceof ImportSizeError ||
      error instanceof MusicCancelledError
    ) {
      throw error;
    }
    if (error instanceof MusicGenerationError) {
      throw error;
    }
    throwMusicFetchError(error, deps.signal, apiKey);
  } finally {
    dispose();
  }
}
