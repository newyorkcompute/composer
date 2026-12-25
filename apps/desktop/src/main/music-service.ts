import {
  MusicCancelledError,
  MusicGenerationError,
  MusicNotConfiguredError,
} from "@composer/ai-music/errors";
import type { MusicGenerationResult } from "@composer/ai-music/result";
import {
  assertSupportedAudioUpload,
  ImportSignatureError,
} from "@composer/desktop/shared/import-file-signatures";
import {
  assertImportFileSize,
  ImportSizeError,
  MAX_IMPORT_FILE_BYTES,
} from "@composer/desktop/shared/import-limits";
import {
  toElevenLabsCompositionPlan,
  tryMapElevenLabsCompositionPlanBody,
} from "@composer/ai-music/elevenlabs-plan";
import type { MusicExtendRequest } from "@composer/desktop/shared/music-extend-schema";
import {
  fetchMusicWithRetries,
  normalizeElevenLabsError,
  readResponseJsonWithAbort,
  throwIfMusicCancelled,
} from "@composer/ai-music/elevenlabs-request";
import { redactApiKey } from "@composer/ai-music/elevenlabs-diagnostics";
import type { RetryDelayDeps } from "@composer/ai-music/elevenlabs-retry";
import {
  musicGenerationRequestSchema,
  musicPlanRequestSchema,
  type MusicGenerationRequest,
  type MusicPlanRequest,
} from "@composer/desktop/shared/music-generation-schema";
import { type CompositionPlan } from "@composer/song/composition-plan";
import {
  musicInpaintRequestSchema,
  type MusicInpaintConfirmationRequiredEnvelope,
  type MusicInpaintRequest,
} from "@composer/desktop/shared/music-inpaint-schema";
import {
  musicReferenceConditioningRequestSchema,
  type MusicReferenceConditioningConfirmationRequiredEnvelope,
  type MusicReferenceConditioningRequest,
} from "@composer/desktop/shared/music-reference-conditioning-schema";
import { buildReferenceConditioningCompositionPlan } from "@composer/desktop/shared/music-reference-conditioning-plan";
import { resolveMusicSourceSongId, type MusicSourceSongResolutionResult } from "./music-source-song-resolution";
import {
  createMusicStemSeparationConfirmationRequiredEnvelope,
  musicStemSeparationRequestSchema,
  type MusicStemSeparationConfirmationRequiredEnvelope,
  type MusicStemSeparationRequest,
} from "@composer/desktop/shared/music-stem-separation-schema";
import {
  calculateStemSeparationTimeoutMs,
  ELEVENLABS_STEM_SEPARATION_URL,
  MAX_STEM_ZIP_COMPRESSED_BYTES,
  MUSIC_STEM_SEPARATION_CONFIRMATION_MESSAGE,
  MUSIC_STEM_SEPARATION_OUTPUT_FORMAT,
} from "@composer/desktop/shared/music-stem-separation-constants";
import {
  assertStemZipCompressedSize,
  extractStemZipEntries,
  MusicStemZipError,
  type ExtractedStemEntry,
} from "./music-stem-zip";
import {
  buildExtendCompositionPlan,
  buildInpaintCompositionPlan,
} from "@composer/desktop/shared/music-inpaint-plan";
import {
  MAX_GENERATION_CHUNK_MS,
  calculateMusicUploadTimeoutMs,
} from "@composer/desktop/shared/music-inpaint-constants";
import {
  createMusicUploadCache,
  type MusicUploadCache,
} from "./music-upload-cache";
import { normalizeMusicLocalError } from "./music-local-errors";
import {
  ELEVENLABS_MUSIC_MODEL_ID,
  ELEVENLABS_MUSIC_OUTPUT_FORMAT,
  type MusicGenerationSuccessMetadata,
} from "@composer/song/music-generation-provenance";
import {
  extractMusicGenerationResponseMetadata,
} from "@composer/ai-music/elevenlabs-headers";
import {
  calculateComposeTimeoutMs,
  calculatePlanDraftTimeoutMs,
  getComposeAudioDurationMs,
} from "@composer/desktop/shared/music-timeout-policy";
import type { MusicProgressPhase } from "@composer/desktop/shared/music-progress-schema";
import { createReceivingAudioProgressThrottler } from "@composer/desktop/shared/music-progress-throttle";
import {
  consumeDetailedMusicStream,
  mergeDetailedStreamProviderSongId,
  type DetailedStreamSongMetadata,
} from "@composer/ai-music/elevenlabs-stream";
import type { SongMetadata } from "@composer/song/music-generation-provenance";
import type { MusicFinetuneSelection } from "@composer/desktop/shared/music-finetune-schema";
import {
  finetuneSelectionToProviderFields,
} from "./music-finetune-selection-service";

export type MusicInpaintDeps = MusicServiceDeps & {
  readAsset?: (assetPath: string, signal?: AbortSignal) => Promise<Uint8Array>;
  uploadCache?: MusicUploadCache;
};

export type MusicStemSeparationDeps = MusicServiceDeps & {
  readAsset?: (assetPath: string, signal?: AbortSignal) => Promise<Uint8Array>;
};

/** Most styles ElevenLabs takes in one list of a plan section. */
const MAX_PLAN_STYLES = 50;

const defaultMusicUploadCache = createMusicUploadCache();

const ELEVENLABS_MUSIC_URL = "https://api.elevenlabs.io/v1/music";
const ELEVENLABS_MUSIC_DETAILED_STREAM_URL =
  "https://api.elevenlabs.io/v1/music/detailed/stream";
const ELEVENLABS_MUSIC_PLAN_URL = "https://api.elevenlabs.io/v1/music/plan";
const ELEVENLABS_MUSIC_UPLOAD_URL = "https://api.elevenlabs.io/v1/music/upload";

export type MusicServiceEnvironment = {
  ELEVENLABS_API_KEY?: string;
};

export type MusicServiceDeps = {
  env?: MusicServiceEnvironment;
  fetch?: typeof fetch;
  signal?: AbortSignal;
  retryDelayDeps?: RetryDelayDeps;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
  selectedFinetune?: MusicFinetuneSelection | null;
  onProgress?: (phase: MusicProgressPhase, metrics?: {
    audioChunkCount?: number;
    decodedAudioBytes?: number;
  }) => void;
};

function applySelectedFinetuneToBody(
  body: Record<string, unknown>,
  deps: MusicServiceDeps,
): Record<string, unknown> {
  return {
    ...body,
    ...finetuneSelectionToProviderFields(deps.selectedFinetune),
  };
}

function applySelectedFinetuneToMetadata(
  metadata: MusicGenerationSuccessMetadata,
  deps: MusicServiceDeps,
): MusicGenerationSuccessMetadata {
  if (!deps.selectedFinetune) {
    return metadata;
  }
  return {
    ...metadata,
    finetuneId: deps.selectedFinetune.finetuneId,
    finetuneStrength: deps.selectedFinetune.strength,
  };
}

function getApiKey(env: MusicServiceEnvironment | undefined): string | null {
  const apiKey = env?.ELEVENLABS_API_KEY ?? process.env.ELEVENLABS_API_KEY;
  const trimmed = apiKey?.trim();
  return trimmed ? trimmed : null;
}

function throwMusicFetchError(
  error: unknown,
  externalSignal: AbortSignal | undefined,
): never {
  if (externalSignal?.aborted) {
    throw new MusicCancelledError();
  }
  throw normalizeMusicProviderError(error);
}

export function normalizeMusicProviderError(
  error: unknown,
): MusicGenerationError {
  if (error instanceof MusicGenerationError) {
    return error;
  }
  if (error instanceof ImportSizeError) {
    return new MusicGenerationError(error.message);
  }
  if (error instanceof ImportSignatureError) {
    return new MusicGenerationError(error.message);
  }
  if (error instanceof MusicStemZipError) {
    return new MusicGenerationError(error.message);
  }
  return normalizeElevenLabsError(error);
}

function rethrowMusicServiceError(
  error: unknown,
  signal: AbortSignal | undefined,
): never {
  if (
    error instanceof MusicNotConfiguredError ||
    error instanceof ImportSizeError ||
    error instanceof MusicCancelledError ||
    error instanceof MusicGenerationError
  ) {
    throw error;
  }
  const localError = normalizeMusicLocalError(error);
  if (localError) {
    throw localError;
  }
  throwMusicFetchError(error, signal);
}

export type StreamSizeValidator = (byteLength: number) => void;

export async function collectMusicStream(
  stream: ReadableStream<Uint8Array>,
  maxBytes = MAX_IMPORT_FILE_BYTES,
  options?: {
    signal?: AbortSignal;
    externalSignal?: AbortSignal;
    assertFinalSize?: StreamSizeValidator;
  },
): Promise<Uint8Array> {
  const signal = options?.signal;
  const externalSignal = options?.externalSignal ?? signal;
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  const abortReader = () => {
    void reader.cancel().catch(() => {});
  };
  signal?.addEventListener("abort", abortReader, { once: true });

  const throwIfAborted = () => {
    if (externalSignal?.aborted) {
      throw new MusicCancelledError();
    }
    if (signal?.aborted) {
      throw new MusicGenerationError("ElevenLabs music generation timed out.");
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
        if (readError instanceof ImportSizeError) {
          throw readError;
        }
        throw new MusicGenerationError("ElevenLabs music generation failed.");
      }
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
    signal?.removeEventListener("abort", abortReader);
    reader.releaseLock();
  }

  throwIfAborted();

  if (totalBytes === 0) {
    throw new ImportSizeError("Import file is empty or invalid.");
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const assertFinalSize = options?.assertFinalSize ?? assertImportFileSize;
  assertFinalSize(merged.byteLength);
  return merged;
}

function mapCompositionPlanResponse(body: unknown): CompositionPlan {
  const mapped = tryMapElevenLabsCompositionPlanBody(body);
  if (mapped.ok) {
    return mapped.plan;
  }
  throw new MusicGenerationError(
    "ElevenLabs returned an invalid composition plan.",
  );
}

function sanitizeProviderSongId(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, 128) : undefined;
}

function parseUploadSongId(body: unknown, headers: Headers): string {
  if (body && typeof body === "object") {
    const record = body as { song_id?: unknown; songId?: unknown };
    const fromBody =
      sanitizeProviderSongId(record.song_id) ??
      sanitizeProviderSongId(record.songId);
    if (fromBody) {
      return fromBody;
    }
  }

  const fromHeaders = extractMusicGenerationResponseMetadata(headers).providerSongId;
  if (fromHeaders) {
    return fromHeaders;
  }

  throw new MusicGenerationError(
    "ElevenLabs upload succeeded but did not return a song ID.",
  );
}

async function uploadMusicAsset(
  audio: Uint8Array,
  filename: string,
  apiKey: string,
  deps: MusicServiceDeps,
): Promise<string> {
  let disposeAbort = () => {};

  try {
    throwIfMusicCancelled(deps.signal);
    const { mimeType } = assertSupportedAudioUpload(audio, filename);
    const fetchMusic = deps.fetch ?? fetch;
    const formData = new FormData();
    formData.append(
      "file",
      new Blob([Buffer.from(audio)], { type: mimeType }),
      filename,
    );

    const { response, abort } = await fetchMusicWithRetries(
      ELEVENLABS_MUSIC_UPLOAD_URL,
      {
        method: "POST",
        headers: {
          "xi-api-key": apiKey,
        },
        body: formData,
      },
      {
        mode: "compose",
        externalSignal: deps.signal,
        deadlineMs:
          (deps.now ?? Date.now)() +
          calculateMusicUploadTimeoutMs(audio.byteLength),
        fetchMusic,
        retryDelayDeps: deps.retryDelayDeps,
        sleep: deps.sleep,
        now: deps.now,
      },
    );
    disposeAbort = abort.dispose;

    let body: unknown;
    try {
      body = await readResponseJsonWithAbort(
        response,
        abort.signal,
        deps.signal,
      );
    } catch (error) {
      if (
        error instanceof MusicCancelledError ||
        error instanceof MusicGenerationError
      ) {
        throw error;
      }
      throw new MusicGenerationError(
        "ElevenLabs upload returned an invalid response.",
      );
    }
    return parseUploadSongId(body, response.headers);
  } catch (error) {
    rethrowMusicServiceError(error, deps.signal);
  } finally {
    disposeAbort();
  }
}

export type MusicInpaintOutcome =
  | MusicGenerationResult
  | MusicInpaintConfirmationRequiredEnvelope;

function createSourceSongResolutionDeps(
  deps: MusicInpaintDeps,
): Parameters<typeof resolveMusicSourceSongId>[2] {
  return {
    ...deps,
    uploadCache: deps.uploadCache ?? defaultMusicUploadCache,
    uploadMusicAsset,
    pathBasename,
    rethrowMusicServiceError,
    throwIfMusicCancelled,
  };
}

function isInpaintConfirmationEnvelope(
  value: unknown,
): value is MusicInpaintConfirmationRequiredEnvelope {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as MusicInpaintConfirmationRequiredEnvelope).kind ===
      "music-inpaint-confirmation-required"
  );
}

function isReferenceConditioningConfirmationEnvelope(
  value: unknown,
): value is MusicReferenceConditioningConfirmationRequiredEnvelope {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as MusicReferenceConditioningConfirmationRequiredEnvelope).kind ===
      "music-reference-conditioning-confirmation-required"
  );
}

export async function inpaintMusic(
  request: MusicInpaintRequest,
  deps: MusicInpaintDeps = {},
): Promise<MusicInpaintOutcome> {
  const parsed = musicInpaintRequestSchema.parse(request);
  const { startMs, endMs } = parsed.replaceRangeMs;
  if (endMs - startMs > MAX_GENERATION_CHUNK_MS) {
    throw new MusicGenerationError(
      `ElevenLabs can change up to ${MAX_GENERATION_CHUNK_MS / 1000} seconds at a time, and this is ${Math.ceil((endMs - startMs) / 1000)} seconds. Nothing was sent. Choose fewer bars, or make a new take of the whole clip.`,
    );
  }
  return composeAroundSourceSong(
    parsed,
    (songId) =>
      buildInpaintCompositionPlan({
        songId,
        sourceWindowMs: parsed.sourceWindowMs,
        replaceRangeMs: parsed.replaceRangeMs,
        generationChunk: parsed.replacement,
      }),
    deps,
  );
}

/**
 * The longest clip that can be made longer. The result is saved as 16-bit stereo
 * WAV at 48 kHz, with room for a service that returns a little more than asked.
 */
const MAX_EXTENDED_MS = Math.floor(MAX_IMPORT_FILE_BYTES / (48 * 4)) - 5_000;

export async function extendMusic(
  request: MusicExtendRequest,
  deps: MusicInpaintDeps = {},
): Promise<MusicInpaintOutcome> {
  const { startMs, endMs } = request.sourceWindowMs;
  if (endMs - startMs + request.addedMs > MAX_EXTENDED_MS) {
    throw new MusicGenerationError(
      `The clip and its new part can be up to ${Math.floor(MAX_EXTENDED_MS / 1000)} seconds together, and this would be ${Math.ceil((endMs - startMs + request.addedMs) / 1000)} seconds. Nothing was sent. Split the clip near the new part, then make the shorter piece longer.`,
    );
  }
  return composeAroundSourceSong(
    request,
    (songId) => buildExtendCompositionPlan(songId, request),
    deps,
  );
}

/** Composes a plan that reuses parts of a clip, uploading the clip first if needed. */
async function composeAroundSourceSong(
  parsed: Pick<
    MusicInpaintRequest,
    "requestId" | "projectGeneration" | "assetPath" | "providerSongId" | "confirmUploadCost"
  >,
  buildPlan: (songId: string) => CompositionPlan,
  deps: MusicInpaintDeps,
): Promise<MusicInpaintOutcome> {
  const apiKey = getApiKey(deps.env);
  if (!apiKey) {
    throw new MusicNotConfiguredError();
  }
  if (deps.signal?.aborted) {
    throw new MusicCancelledError();
  }

  const sourceResolution = await resolveMusicSourceSongId(
    {
      projectGeneration: parsed.projectGeneration,
      assetPath: parsed.assetPath,
      providerSongId: parsed.providerSongId,
      confirmUploadCost: parsed.confirmUploadCost,
      purpose: "inpaint",
    },
    apiKey,
    createSourceSongResolutionDeps(deps),
  );
  if (isInpaintConfirmationEnvelope(sourceResolution)) {
    return sourceResolution;
  }
  const { songId: sourceSongId, sourceProviderSongId } =
    sourceResolution as MusicSourceSongResolutionResult;

  const compositionPlan = buildPlan(sourceSongId);

  return composeMusicFromPlan(
    compositionPlan,
    {
      clientRequestId: parsed.requestId,
      generationMode: "inpaint",
      submittedCompositionPlan: compositionPlan,
      sourceProviderSongId,
    },
    deps,
  );
}

export type MusicReferenceConditioningOutcome =
  | MusicGenerationResult
  | MusicReferenceConditioningConfirmationRequiredEnvelope;

/** A plan has no instrumental switch, so vocals are named as a style to avoid. */
function withoutVocals(
  generation: MusicReferenceConditioningRequest["generation"],
): MusicReferenceConditioningRequest["generation"] {
  return {
    ...generation,
    negativeStyles: [
      "vocals",
      ...generation.negativeStyles.slice(0, MAX_PLAN_STYLES - 1),
    ],
  };
}

export async function generateMusicWithReference(
  request: MusicReferenceConditioningRequest,
  deps: MusicInpaintDeps = {},
): Promise<MusicReferenceConditioningOutcome> {
  const parsed = musicReferenceConditioningRequestSchema.parse(request);
  const apiKey = getApiKey(deps.env);
  if (!apiKey) {
    throw new MusicNotConfiguredError();
  }
  if (deps.signal?.aborted) {
    throw new MusicCancelledError();
  }

  const sourceResolution = await resolveMusicSourceSongId(
    {
      projectGeneration: parsed.projectGeneration,
      assetPath: parsed.assetPath,
      providerSongId: parsed.providerSongId,
      confirmUploadCost: parsed.confirmUploadCost,
      purpose: "referenceConditioning",
    },
    apiKey,
    createSourceSongResolutionDeps(deps),
  );
  if (isReferenceConditioningConfirmationEnvelope(sourceResolution)) {
    return sourceResolution;
  }
  const { songId: sourceSongId, sourceProviderSongId } =
    sourceResolution as MusicSourceSongResolutionResult;

  const compositionPlan = buildReferenceConditioningCompositionPlan({
    songId: sourceSongId,
    referenceRangeMs: parsed.referenceRangeMs,
    outputDurationMs: parsed.outputDurationMs,
    generation: parsed.forceInstrumental
      ? withoutVocals(parsed.generation)
      : parsed.generation,
    conditionStrength: parsed.conditionStrength,
  });

  return composeMusicFromPlan(
    compositionPlan,
    {
      clientRequestId: parsed.requestId,
      generationMode: "referenceConditioning",
      submittedCompositionPlan: compositionPlan,
      sourceProviderSongId,
    },
    deps,
  );
}

function pathBasename(assetPath: string): string {
  const normalized = assetPath.replaceAll("\\", "/");
  const parts = normalized.split("/");
  return parts[parts.length - 1] || "clip.mp3";
}

async function composeMusicFromPlan(
  compositionPlan: CompositionPlan,
  metadataBase: Pick<
    MusicGenerationSuccessMetadata,
    | "clientRequestId"
    | "generationMode"
    | "submittedCompositionPlan"
    | "sourceProviderSongId"
  >,
  deps: MusicServiceDeps,
): Promise<MusicGenerationResult> {
  const apiKey = getApiKey(deps.env);
  if (!apiKey) {
    throw new MusicNotConfiguredError();
  }
  if (deps.signal?.aborted) {
    throw new MusicCancelledError();
  }

  const fetchMusic = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  const deadlineMs =
    now() +
    calculateComposeTimeoutMs(
      compositionPlan.chunks.reduce((sum, chunk) => {
        if (chunk.kind === "audioReference") {
          return sum + (chunk.rangeMs.endMs - chunk.rangeMs.startMs);
        }
        return sum + chunk.durationMs;
      }, 0),
    );

  const requestBody = applySelectedFinetuneToBody(
    {
      composition_plan: toElevenLabsCompositionPlan(compositionPlan),
      model_id: ELEVENLABS_MUSIC_MODEL_ID,
      store_for_inpainting: true,
    },
    deps,
  );

  let disposeResponseAbort = () => {};

  try {
    const { response, abort } = await fetchMusicWithRetries(
      `${ELEVENLABS_MUSIC_URL}?output_format=${ELEVENLABS_MUSIC_OUTPUT_FORMAT}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "xi-api-key": apiKey,
        },
        body: JSON.stringify(requestBody),
      },
      {
        mode: "compose",
        externalSignal: deps.signal,
        deadlineMs,
        fetchMusic,
        retryDelayDeps: deps.retryDelayDeps,
        sleep: deps.sleep,
        now,
      },
    );
    disposeResponseAbort = abort.dispose;

    if (!response.body) {
      throw new MusicGenerationError(
        "ElevenLabs returned an empty music response.",
      );
    }

    const audio = await collectMusicStream(response.body, MAX_IMPORT_FILE_BYTES, {
      signal: abort.signal,
      externalSignal: deps.signal,
    });

    const responseMetadata = extractMusicGenerationResponseMetadata(
      response.headers,
    );
    const metadata: MusicGenerationSuccessMetadata = applySelectedFinetuneToMetadata(
      {
        ...metadataBase,
        ...responseMetadata,
      },
      deps,
    );

    if (metadata.generationMode === "inpaint" && !metadata.providerSongId) {
      throw new MusicGenerationError(
        "ElevenLabs inpainting succeeded but did not return a reusable song ID.",
      );
    }

    return { audio, metadata };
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
    throwMusicFetchError(error, deps.signal);
  } finally {
    disposeResponseAbort();
  }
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
  const now = deps.now ?? Date.now;
  const deadlineMs =
    now() + calculatePlanDraftTimeoutMs(parsed.musicLengthMs);

  try {
    const { response, abort } = await fetchMusicWithRetries(
      ELEVENLABS_MUSIC_PLAN_URL,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "xi-api-key": apiKey,
        },
        body: JSON.stringify({
          prompt: parsed.prompt,
          music_length_ms: parsed.musicLengthMs,
          model_id: ELEVENLABS_MUSIC_MODEL_ID,
          ...(parsed.sourceCompositionPlan
            ? {
                source_composition_plan: toElevenLabsCompositionPlan(
                  parsed.sourceCompositionPlan,
                ),
              }
            : {}),
        }),
      },
      {
        mode: "plan",
        externalSignal: deps.signal,
        deadlineMs,
        fetchMusic,
        retryDelayDeps: deps.retryDelayDeps,
        sleep: deps.sleep,
        now,
      },
    );

    try {
      let responseBody: unknown;
      try {
        responseBody = await readResponseJsonWithAbort(
          response,
          abort.signal,
          deps.signal,
        );
      } catch (error) {
        if (
          error instanceof MusicCancelledError ||
          error instanceof MusicGenerationError
        ) {
          throw error;
        }
        throw new MusicGenerationError(
          "ElevenLabs returned an invalid composition plan.",
        );
      }

      return mapCompositionPlanResponse(responseBody);
    } finally {
      abort.dispose();
    }
  } catch (error) {
    if (
      error instanceof MusicNotConfiguredError ||
      error instanceof MusicGenerationError ||
      error instanceof MusicCancelledError
    ) {
      throw error;
    }
    throwMusicFetchError(error, deps.signal);
  }
}

function mapStreamSongMetadata(
  metadata: DetailedStreamSongMetadata | undefined,
): SongMetadata | undefined {
  if (!metadata) {
    return undefined;
  }
  const hasContent =
    metadata.title ||
    metadata.description ||
    (metadata.genres && metadata.genres.length > 0) ||
    (metadata.languages && metadata.languages.length > 0) ||
    metadata.explicit !== undefined;
  return hasContent ? metadata : undefined;
}

function compositionPlansEqual(
  left: CompositionPlan,
  right: CompositionPlan,
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function resolveProviderCompositionPlan(input: {
  generationMode: "prompt" | "compositionPlan";
  submittedCompositionPlan?: CompositionPlan;
  streamPlan?: CompositionPlan;
}): CompositionPlan | undefined {
  if (!input.streamPlan) {
    return undefined;
  }
  if (input.generationMode === "prompt") {
    return input.streamPlan;
  }
  if (
    input.submittedCompositionPlan &&
    compositionPlansEqual(input.submittedCompositionPlan, input.streamPlan)
  ) {
    return undefined;
  }
  return input.streamPlan;
}

function emitMusicProgress(
  deps: MusicServiceDeps,
  phase: MusicProgressPhase,
  metrics?: {
    audioChunkCount?: number;
    decodedAudioBytes?: number;
  },
): void {
  if (!deps.onProgress) {
    return;
  }
  try {
    deps.onProgress(phase, metrics);
  } catch {
    // Progress delivery is best-effort and must not fail generation.
  }
}

function redactMusicGenerationError(
  error: MusicGenerationError,
  apiKey: string,
): MusicGenerationError {
  const redactedMessage = redactApiKey(error.message, apiKey);
  const redactedPromptSuggestion = error.promptSuggestion
    ? redactApiKey(error.promptSuggestion, apiKey)
    : undefined;
  if (
    redactedMessage === error.message
    && redactedPromptSuggestion === error.promptSuggestion
  ) {
    return error;
  }
  return new MusicGenerationError(
    redactedMessage === error.message
      ? error.message
      : "ElevenLabs music generation failed.",
    {
      requestId: error.requestId,
      promptSuggestion:
        redactedPromptSuggestion !== error.promptSuggestion
          ? undefined
          : error.promptSuggestion,
      compositionPlanSuggestion: error.compositionPlanSuggestion,
      retryAfterMs: error.retryAfterMs,
      compositionPlanSuggestionUnusable: error.compositionPlanSuggestionUnusable,
    },
  );
}

async function composeMusicFromPrompt(
  parsed: Extract<MusicGenerationRequest, { prompt: string }>,
  deps: MusicServiceDeps,
): Promise<MusicGenerationResult> {
  const apiKey = getApiKey(deps.env);
  if (!apiKey) {
    throw new MusicNotConfiguredError();
  }
  if (deps.signal?.aborted) {
    throw new MusicCancelledError();
  }

  const fetchMusic = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  const deadlineMs =
    now() + calculateComposeTimeoutMs(getComposeAudioDurationMs(parsed));

  const requestBody = applySelectedFinetuneToBody(
    {
      prompt: parsed.prompt,
      music_length_ms: parsed.musicLengthMs,
      model_id: ELEVENLABS_MUSIC_MODEL_ID,
      force_instrumental: parsed.forceInstrumental ?? true,
    },
    deps,
  );

  let disposeResponseAbort = () => {};

  try {
    const { response, abort } = await fetchMusicWithRetries(
      `${ELEVENLABS_MUSIC_URL}?output_format=${ELEVENLABS_MUSIC_OUTPUT_FORMAT}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "xi-api-key": apiKey,
        },
        body: JSON.stringify(requestBody),
      },
      {
        mode: "compose",
        externalSignal: deps.signal,
        deadlineMs,
        fetchMusic,
        retryDelayDeps: deps.retryDelayDeps,
        sleep: deps.sleep,
        now,
      },
    );
    disposeResponseAbort = abort.dispose;

    if (!response.body) {
      throw new MusicGenerationError(
        "ElevenLabs returned an empty music response.",
      );
    }

    const audio = await collectMusicStream(response.body, MAX_IMPORT_FILE_BYTES, {
      signal: abort.signal,
      externalSignal: deps.signal,
    });

    const responseMetadata = extractMusicGenerationResponseMetadata(
      response.headers,
    );
    const metadata: MusicGenerationSuccessMetadata = applySelectedFinetuneToMetadata(
      {
        clientRequestId: parsed.requestId,
        generationMode: "prompt",
        providerPrompt: parsed.prompt,
        ...responseMetadata,
      },
      deps,
    );

    return { audio, metadata };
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
    throwMusicFetchError(error, deps.signal);
  } finally {
    disposeResponseAbort();
  }
}

/** Longest prompt ElevenLabs accepts, with any lyrics. */
const MAX_ELEVENLABS_PROMPT_LENGTH = 4_100;

function buildElevenLabsPrompt({
  prompt,
  lyrics,
}: Extract<MusicGenerationRequest, { prompt: string }>): string {
  if (!lyrics) return prompt;
  const withLyrics = `${prompt}\n\nLyrics:\n${lyrics}`;
  if (withLyrics.length > MAX_ELEVENLABS_PROMPT_LENGTH) {
    throw new MusicGenerationError(
      `ElevenLabs takes a prompt and lyrics of ${MAX_ELEVENLABS_PROMPT_LENGTH} characters together, and these are ${withLyrics.length}. Nothing was generated. Put the lyrics in the sections of a composition plan instead.`,
    );
  }
  return withLyrics;
}

export async function composeMusicWithDetailedStream(
  requestBody: Record<string, unknown>,
  metadataBase: Pick<
    MusicGenerationSuccessMetadata,
    | "clientRequestId"
    | "generationMode"
    | "providerPrompt"
    | "submittedCompositionPlan"
    | "sourceProviderSongId"
  >,
  deps: MusicServiceDeps,
  deadlineMs: number,
): Promise<MusicGenerationResult> {
  const apiKey = getApiKey(deps.env);
  if (!apiKey) {
    throw new MusicNotConfiguredError();
  }
  if (deps.signal?.aborted) {
    throw new MusicCancelledError();
  }

  const fetchMusic = deps.fetch ?? fetch;
  let disposeResponseAbort = () => {};
  emitMusicProgress(deps, "connecting");

  try {
    const { response, abort } = await fetchMusicWithRetries(
      `${ELEVENLABS_MUSIC_DETAILED_STREAM_URL}?output_format=${ELEVENLABS_MUSIC_OUTPUT_FORMAT}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
          "xi-api-key": apiKey,
        },
        body: JSON.stringify(
          applySelectedFinetuneToBody(
            {
              ...requestBody,
              model_id: ELEVENLABS_MUSIC_MODEL_ID,
              // Later edits name the song by its ID, which works only if it is stored.
              store_for_inpainting: true,
              with_timestamps: true,
              with_waveform_visual: true,
            },
            deps,
          ),
        ),
      },
      {
        mode: "compose",
        externalSignal: deps.signal,
        deadlineMs,
        fetchMusic,
        retryDelayDeps: deps.retryDelayDeps,
        sleep: deps.sleep,
        now: deps.now,
      },
    );
    disposeResponseAbort = abort.dispose;

    if (!response.body) {
      throw new MusicGenerationError(
        "ElevenLabs returned an empty music response.",
      );
    }

    let planReadyEmitted = false;
    let metadataReadyEmitted = false;
    const throttleReceivingAudio = createReceivingAudioProgressThrottler({
      now: deps.now,
    });

    const accumulator = await consumeDetailedMusicStream(response.body, {
      signal: abort.signal,
      externalSignal: deps.signal,
      maxDecodedAudioBytes: MAX_IMPORT_FILE_BYTES,
      onEvent: (state) => {
        if (state.providerCompositionPlan && !planReadyEmitted) {
          planReadyEmitted = true;
          emitMusicProgress(deps, "plan-ready");
        }
        if (state.songMetadata && !metadataReadyEmitted) {
          metadataReadyEmitted = true;
          emitMusicProgress(deps, "metadata-ready");
        }
        if (state.audioChunkCount > 0) {
          throttleReceivingAudio(
            {
              audioChunkCount: state.audioChunkCount,
              decodedAudioBytes: state.decodedAudioBytes,
            },
            () =>
              emitMusicProgress(deps, "receiving-audio", {
                audioChunkCount: state.audioChunkCount,
                decodedAudioBytes: state.decodedAudioBytes,
              }),
          );
        }
      },
    });

    const streamMetrics = {
      audioChunkCount: accumulator.audioChunkCount,
      decodedAudioBytes: accumulator.decodedAudioBytes,
    };
    emitMusicProgress(deps, "finalizing", streamMetrics);
    const audio = accumulator.finalize();
    assertImportFileSize(audio.byteLength);

    const responseMetadata = extractMusicGenerationResponseMetadata(
      response.headers,
    );
    const mergedSongId = mergeDetailedStreamProviderSongId({
      headerSongId: responseMetadata.providerSongId,
      streamSongId: accumulator.providerSongId,
    });
    const providerCompositionPlan = resolveProviderCompositionPlan({
      generationMode: metadataBase.generationMode as
        | "prompt"
        | "compositionPlan",
      submittedCompositionPlan: metadataBase.submittedCompositionPlan,
      streamPlan: accumulator.providerCompositionPlan,
    });

    const songMetadata = mapStreamSongMetadata(accumulator.songMetadata);
    const metadata: MusicGenerationSuccessMetadata = applySelectedFinetuneToMetadata(
      {
        ...metadataBase,
        ...responseMetadata,
        ...(mergedSongId.providerSongId
          ? { providerSongId: mergedSongId.providerSongId }
          : {}),
        ...(mergedSongId.streamProviderSongId
          ? { streamProviderSongId: mergedSongId.streamProviderSongId }
          : {}),
        ...(mergedSongId.providerSongIdConflict
          ? { providerSongIdConflict: true as const }
          : {}),
        ...(songMetadata ? { songMetadata } : {}),
        ...(accumulator.wordTimestamps
          ? { wordTimestamps: accumulator.wordTimestamps }
          : {}),
        ...(accumulator.waveformVisual
          ? { waveformVisual: accumulator.waveformVisual }
          : {}),
        ...(providerCompositionPlan
          ? { providerCompositionPlan }
          : {}),
      },
      deps,
    );

    return { audio, metadata, streamMetrics };
  } catch (error) {
    if (
      error instanceof MusicNotConfiguredError ||
      error instanceof ImportSizeError ||
      error instanceof MusicCancelledError
    ) {
      throw error;
    }
    if (error instanceof MusicGenerationError) {
      throw redactMusicGenerationError(error, apiKey);
    }
    throwMusicFetchError(error, deps.signal);
  } finally {
    disposeResponseAbort();
  }
}

export async function generateMusicWithDetailedStream(
  request: MusicGenerationRequest,
  deps: MusicServiceDeps = {},
): Promise<MusicGenerationResult> {
  const parsed = musicGenerationRequestSchema.parse(request);
  const now = deps.now ?? Date.now;

  if ("compositionPlan" in parsed) {
    const musicLengthMs = parsed.compositionPlan.chunks.reduce((sum, chunk) => {
      if (chunk.kind === "audioReference") {
        return sum + (chunk.rangeMs.endMs - chunk.rangeMs.startMs);
      }
      return sum + chunk.durationMs;
    }, 0);
    const deadlineMs =
      now() + calculateComposeTimeoutMs(musicLengthMs);

    return composeMusicWithDetailedStream(
      {
        composition_plan: toElevenLabsCompositionPlan(parsed.compositionPlan),
      },
      {
        clientRequestId: parsed.requestId,
        generationMode: "compositionPlan",
        submittedCompositionPlan: parsed.compositionPlan,
      },
      deps,
      deadlineMs,
    );
  }

  const deadlineMs =
    now() + calculateComposeTimeoutMs(getComposeAudioDurationMs(parsed));

  return composeMusicWithDetailedStream(
    {
      prompt: buildElevenLabsPrompt(parsed),
      music_length_ms: parsed.musicLengthMs,
      force_instrumental: parsed.forceInstrumental ?? true,
    },
    {
      clientRequestId: parsed.requestId,
      generationMode: "prompt",
      providerPrompt: parsed.prompt,
    },
    deps,
    deadlineMs,
  );
}

export async function generateMusicDetailed(
  request: MusicGenerationRequest,
  deps: MusicServiceDeps = {},
): Promise<MusicGenerationResult> {
  const parsed = musicGenerationRequestSchema.parse(request);
  const apiKey = getApiKey(deps.env);
  if (!apiKey) {
    throw new MusicNotConfiguredError();
  }
  if (deps.signal?.aborted) {
    throw new MusicCancelledError();
  }

  if ("compositionPlan" in parsed) {
    return composeMusicFromPlan(
      parsed.compositionPlan,
      {
        clientRequestId: parsed.requestId,
        generationMode: "compositionPlan",
        submittedCompositionPlan: parsed.compositionPlan,
      },
      deps,
    );
  }

  return composeMusicFromPrompt(parsed, deps);
}

export async function generateMusic(
  request: MusicGenerationRequest,
  deps: MusicServiceDeps = {},
): Promise<Uint8Array> {
  const result = await generateMusicDetailed(request, deps);
  return result.audio;
}

export interface MusicStemSeparationResult {
  stems: ExtractedStemEntry[];
  metadata: MusicGenerationSuccessMetadata;
}

export type MusicStemSeparationOutcome =
  | MusicStemSeparationResult
  | MusicStemSeparationConfirmationRequiredEnvelope;

export async function separateMusicStems(
  request: MusicStemSeparationRequest,
  deps: MusicStemSeparationDeps = {},
): Promise<MusicStemSeparationOutcome> {
  const parsed = musicStemSeparationRequestSchema.parse(request);
  const apiKey = getApiKey(deps.env);
  if (!apiKey) {
    throw new MusicNotConfiguredError();
  }
  if (deps.signal?.aborted) {
    throw new MusicCancelledError();
  }

  if (!parsed.confirmCost) {
    return createMusicStemSeparationConfirmationRequiredEnvelope(
      MUSIC_STEM_SEPARATION_CONFIRMATION_MESSAGE,
    );
  }

  if (!deps.readAsset) {
    throw new MusicGenerationError(
      "Stem separation is unavailable for this request.",
    );
  }

  const filename = pathBasename(parsed.assetPath);
  let audio: Uint8Array;
  try {
    audio = await deps.readAsset(parsed.assetPath, deps.signal);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new MusicCancelledError();
    }
    rethrowMusicServiceError(error, deps.signal);
  }
  throwIfMusicCancelled(deps.signal);

  const fetchMusic = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  const deadlineMs = now() + calculateStemSeparationTimeoutMs(audio.byteLength);
  const formData = new FormData();
  const { mimeType } = assertSupportedAudioUpload(audio, filename);
  formData.append(
    "file",
    new Blob([Buffer.from(audio)], { type: mimeType }),
    filename,
  );
  formData.append(
    "stem_variation_id",
    parsed.vocalsOnly ? "two_stems_v1" : "six_stems_v1",
  );

  let disposeResponseAbort = () => {};

  try {
    const { response, abort } = await fetchMusicWithRetries(
      `${ELEVENLABS_STEM_SEPARATION_URL}?output_format=${MUSIC_STEM_SEPARATION_OUTPUT_FORMAT}`,
      {
        method: "POST",
        headers: {
          "xi-api-key": apiKey,
        },
        body: formData,
      },
      {
        mode: "compose",
        externalSignal: deps.signal,
        deadlineMs,
        fetchMusic,
        retryDelayDeps: deps.retryDelayDeps,
        sleep: deps.sleep,
        now,
      },
    );
    disposeResponseAbort = abort.dispose;
    throwIfMusicCancelled(deps.signal);

    if (!response.body) {
      throw new MusicGenerationError(
        "ElevenLabs returned an empty stem separation response.",
      );
    }

    const zipBytes = await collectMusicStream(
      response.body,
      MAX_STEM_ZIP_COMPRESSED_BYTES,
      {
        signal: abort.signal,
        externalSignal: deps.signal,
        assertFinalSize: assertStemZipCompressedSize,
      },
    );
    throwIfMusicCancelled(deps.signal);

    const stems = await extractStemZipEntries(zipBytes, {
      signal: deps.signal,
    });
    throwIfMusicCancelled(deps.signal);

    const responseMetadata = extractMusicGenerationResponseMetadata(
      response.headers,
    );
    const metadata: MusicGenerationSuccessMetadata = {
      clientRequestId: parsed.requestId,
      generationMode: "stemSeparation",
      ...responseMetadata,
    };

    return { stems, metadata };
  } catch (error) {
    if (
      error instanceof MusicNotConfiguredError ||
      error instanceof ImportSizeError ||
      error instanceof MusicCancelledError ||
      error instanceof MusicGenerationError
    ) {
      throw error;
    }
    throwMusicFetchError(error, deps.signal);
  } finally {
    disposeResponseAbort();
  }
}
