import type { CompositionPlan } from "@composer/song/composition-plan";
import {
  ELEVENLABS_MUSIC_MODEL_ID,
  ELEVENLABS_MUSIC_OUTPUT_FORMAT,
  type MusicGenerationSuccessMetadata,
  type SongMetadata,
} from "@composer/song/music-generation-provenance";

import { redactApiKey } from "./elevenlabs-diagnostics";
import { extractMusicGenerationResponseMetadata } from "./elevenlabs-headers";
import {
  toElevenLabsCompositionPlan,
  tryMapElevenLabsCompositionPlanBody,
} from "./elevenlabs-plan";
import { createReceivingAudioProgressThrottler } from "./elevenlabs-progress";
import {
  fetchMusicWithRetries,
  normalizeElevenLabsError,
  readResponseJsonWithAbort,
  throwIfMusicCancelled,
} from "./elevenlabs-request";
import type { RetryDelayDeps } from "./elevenlabs-retry";
import {
  consumeDetailedMusicStream,
  mergeDetailedStreamProviderSongId,
  type DetailedStreamSongMetadata,
} from "./elevenlabs-stream";
import {
  calculateComposeTimeoutMs,
  calculateMusicUploadTimeoutMs,
  calculatePlanDraftTimeoutMs,
  getCompositionPlanTotalDurationMs,
} from "./elevenlabs-timeouts";
import { MusicCancelledError, MusicGenerationError, MusicNotConfiguredError } from "./errors";
import type { MusicGenerationResult } from "./result";

const ELEVENLABS_MUSIC_URL = "https://api.elevenlabs.io/v1/music";

/** Room for 5 minutes of 48 kHz stereo WAV. */
const DEFAULT_MAX_AUDIO_BYTES = 64 * 1024 * 1024;

/** Longest prompt ElevenLabs accepts, with any lyrics. */
const MAX_PROMPT_LENGTH = 4_100;

export type ElevenLabsDeps = {
  apiKey?: string;
  fetch?: typeof fetch;
  signal?: AbortSignal;
  retryDelayDeps?: RetryDelayDeps;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
};

export type ElevenLabsComposeDeps = ElevenLabsDeps & {
  /** A sound trained on your own music. */
  finetune?: { finetuneId: string; strength: number } | null;
  /** Stops when the song gets larger than this. */
  maxAudioBytes?: number;
};

export type ElevenLabsProgressPhase =
  | "connecting"
  | "plan-ready"
  | "metadata-ready"
  | "receiving-audio"
  | "finalizing";

export type ElevenLabsProgressMetrics = {
  audioChunkCount?: number;
  decodedAudioBytes?: number;
};

export type ElevenLabsGenerateDeps = ElevenLabsComposeDeps & {
  onProgress?: (phase: ElevenLabsProgressPhase, metrics?: ElevenLabsProgressMetrics) => void;
};

export function requireElevenLabsApiKey({ apiKey, signal }: ElevenLabsDeps): string {
  const trimmed = apiKey?.trim();
  if (!trimmed) {
    throw new MusicNotConfiguredError();
  }
  throwIfMusicCancelled(signal);
  return trimmed;
}

function redactMusicGenerationError(
  error: MusicGenerationError,
  apiKey: string,
): MusicGenerationError {
  const message = redactApiKey(error.message, apiKey);
  const promptSuggestion = error.promptSuggestion && redactApiKey(error.promptSuggestion, apiKey);
  if (message === error.message && promptSuggestion === error.promptSuggestion) {
    return error;
  }
  return new MusicGenerationError(
    message === error.message ? message : "ElevenLabs music generation failed.",
    {
      requestId: error.requestId,
      promptSuggestion:
        promptSuggestion === error.promptSuggestion ? promptSuggestion : undefined,
      compositionPlanSuggestion: error.compositionPlanSuggestion,
      retryAfterMs: error.retryAfterMs,
      compositionPlanSuggestionUnusable: error.compositionPlanSuggestionUnusable,
    },
  );
}

/**
 * Sends a request and reads its response. Whatever goes wrong ends as one of the
 * errors in `errors.ts`, and never with the API key in it.
 */
export async function requestElevenLabs<T>(
  url: string,
  init: { headers?: Record<string, string>; body: string | FormData },
  { mode, timeoutMs }: { mode: "compose" | "plan"; timeoutMs: number },
  deps: ElevenLabsDeps,
  read: (response: Response, signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const apiKey = requireElevenLabsApiKey(deps);
  let dispose = () => {};
  try {
    const { response, abort } = await fetchMusicWithRetries(
      url,
      { method: "POST", headers: { ...init.headers, "xi-api-key": apiKey }, body: init.body },
      {
        mode,
        externalSignal: deps.signal,
        deadlineMs: (deps.now ?? Date.now)() + timeoutMs,
        fetchMusic: deps.fetch ?? fetch,
        retryDelayDeps: deps.retryDelayDeps,
        sleep: deps.sleep,
        now: deps.now,
      },
    );
    dispose = abort.dispose;
    return await read(response, abort.signal);
  } catch (error) {
    if (error instanceof MusicCancelledError) throw error;
    if (error instanceof MusicGenerationError) throw redactMusicGenerationError(error, apiKey);
    throwIfMusicCancelled(deps.signal);
    throw normalizeElevenLabsError(error);
  } finally {
    dispose();
  }
}

/** Reads a response of up to `maxBytes`. */
export async function readElevenLabsBytes(
  response: Response,
  {
    maxBytes,
    signal,
    externalSignal,
  }: { maxBytes: number; signal: AbortSignal; externalSignal?: AbortSignal },
): Promise<Uint8Array> {
  const throwIfAborted = () => {
    throwIfMusicCancelled(externalSignal);
    if (signal.aborted) {
      throw new MusicGenerationError("ElevenLabs music generation timed out.");
    }
  };
  if (!response.body) {
    throw new MusicGenerationError("ElevenLabs returned an empty response.");
  }

  const reader = response.body.getReader();
  const abortReader = () => {
    void reader.cancel().catch(() => {});
  };
  signal.addEventListener("abort", abortReader, { once: true });
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new MusicGenerationError(
          `ElevenLabs returned more than ${Math.round(maxBytes / (1024 * 1024))} MB.`,
        );
      }
      chunks.push(value);
    }
  } catch (error) {
    throwIfAborted();
    throw error;
  } finally {
    signal.removeEventListener("abort", abortReader);
    reader.releaseLock();
  }

  throwIfAborted();
  if (totalBytes === 0) {
    throw new MusicGenerationError("ElevenLabs returned an empty response.");
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** Later edits name the song by its ID, which works only if it is stored. */
function composeBody(body: Record<string, unknown>, { finetune }: ElevenLabsComposeDeps): string {
  return JSON.stringify({
    ...body,
    model_id: ELEVENLABS_MUSIC_MODEL_ID,
    store_for_inpainting: true,
    ...(finetune
      ? { finetune_id: finetune.finetuneId, finetune_strength: finetune.strength }
      : {}),
  });
}

function finetuneMetadata({ finetune }: ElevenLabsComposeDeps) {
  return finetune
    ? { finetuneId: finetune.finetuneId, finetuneStrength: finetune.strength }
    : {};
}

/** The prompt with its lyrics. `ifTooLong` tells the user what to do when they don't fit. */
export function elevenLabsPrompt(
  prompt: string,
  lyrics: string | undefined,
  ifTooLong = "Put the lyrics in the sections of a composition plan instead.",
): string {
  if (!lyrics) return prompt;
  const withLyrics = `${prompt}\n\nLyrics:\n${lyrics}`;
  if (withLyrics.length > MAX_PROMPT_LENGTH) {
    throw new MusicGenerationError(
      `ElevenLabs takes a prompt and lyrics of ${MAX_PROMPT_LENGTH} characters together, and these are ${withLyrics.length}. Nothing was generated. ${ifTooLong}`,
    );
  }
  return withLyrics;
}

function mapStreamSongMetadata(
  metadata: DetailedStreamSongMetadata | undefined,
): SongMetadata | undefined {
  const hasContent =
    metadata?.title ||
    metadata?.description ||
    metadata?.genres?.length ||
    metadata?.languages?.length ||
    metadata?.explicit !== undefined;
  return hasContent ? metadata : undefined;
}

export type ElevenLabsGenerateInput = { requestId: string } & (
  | {
      prompt: string;
      musicLengthMs: number;
      /** On unless there are `lyrics`, or it is set to false. */
      forceInstrumental?: boolean;
      /** Words to sing. */
      lyrics?: string;
    }
  | { compositionPlan: CompositionPlan }
);

/** Writes a song from a prompt or a plan, and reports how far it is. */
export async function generateElevenLabsMusic(
  input: ElevenLabsGenerateInput,
  deps: ElevenLabsGenerateDeps,
): Promise<MusicGenerationResult> {
  const plan = "compositionPlan" in input ? input.compositionPlan : undefined;
  const request =
    "compositionPlan" in input
      ? {
          lengthMs: getCompositionPlanTotalDurationMs(input.compositionPlan),
          body: { composition_plan: toElevenLabsCompositionPlan(input.compositionPlan) },
          metadata: {
            generationMode: "compositionPlan" as const,
            submittedCompositionPlan: input.compositionPlan,
          },
        }
      : {
          lengthMs: input.musicLengthMs,
          body: {
            prompt: elevenLabsPrompt(input.prompt, input.lyrics),
            music_length_ms: input.musicLengthMs,
            force_instrumental: input.forceInstrumental ?? !input.lyrics,
          },
          metadata: { generationMode: "prompt" as const, providerPrompt: input.prompt },
        };

  const emitProgress: NonNullable<ElevenLabsGenerateDeps["onProgress"]> = (phase, metrics) => {
    try {
      deps.onProgress?.(phase, metrics);
    } catch {
      // Progress delivery is best-effort and must not fail generation.
    }
  };

  requireElevenLabsApiKey(deps);
  emitProgress("connecting");
  return requestElevenLabs(
    `${ELEVENLABS_MUSIC_URL}/detailed/stream?output_format=${ELEVENLABS_MUSIC_OUTPUT_FORMAT}`,
    {
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: composeBody(
        { ...request.body, with_timestamps: true },
        deps,
      ),
    },
    { mode: "compose", timeoutMs: calculateComposeTimeoutMs(request.lengthMs) },
    deps,
    async (response, signal) => {
      if (!response.body) {
        throw new MusicGenerationError("ElevenLabs returned an empty response.");
      }
      let planReadyEmitted = false;
      let metadataReadyEmitted = false;
      const throttleReceivingAudio = createReceivingAudioProgressThrottler({ now: deps.now });

      const song = await consumeDetailedMusicStream(response.body, {
        signal,
        externalSignal: deps.signal,
        maxDecodedAudioBytes: deps.maxAudioBytes ?? DEFAULT_MAX_AUDIO_BYTES,
        onEvent: (state) => {
          if (state.providerCompositionPlan && !planReadyEmitted) {
            planReadyEmitted = true;
            emitProgress("plan-ready");
          }
          if (state.songMetadata && !metadataReadyEmitted) {
            metadataReadyEmitted = true;
            emitProgress("metadata-ready");
          }
          if (state.audioChunkCount > 0) {
            const metrics = {
              audioChunkCount: state.audioChunkCount,
              decodedAudioBytes: state.decodedAudioBytes,
            };
            throttleReceivingAudio(metrics, () => emitProgress("receiving-audio", metrics));
          }
        },
      });

      const streamMetrics = {
        audioChunkCount: song.audioChunkCount,
        decodedAudioBytes: song.decodedAudioBytes,
      };
      emitProgress("finalizing", streamMetrics);
      const audio = song.finalize();
      if (audio.byteLength === 0) {
        throw new MusicGenerationError("ElevenLabs returned an empty response.");
      }

      const responseMetadata = extractMusicGenerationResponseMetadata(response.headers);
      const songIds = mergeDetailedStreamProviderSongId({
        headerSongId: responseMetadata.providerSongId,
        streamSongId: song.providerSongId,
      });
      const songMetadata = mapStreamSongMetadata(song.songMetadata);
      const streamPlan = song.providerCompositionPlan;
      // Only worth keeping when it isn't the plan that was sent.
      const planChanged = JSON.stringify(streamPlan) !== JSON.stringify(plan);
      const metadata: MusicGenerationSuccessMetadata = {
        clientRequestId: input.requestId,
        ...request.metadata,
        ...responseMetadata,
        ...(songIds.providerSongId ? { providerSongId: songIds.providerSongId } : {}),
        ...(songIds.streamProviderSongId
          ? { streamProviderSongId: songIds.streamProviderSongId }
          : {}),
        ...(songIds.providerSongIdConflict ? { providerSongIdConflict: true as const } : {}),
        ...(songMetadata ? { songMetadata } : {}),
        ...(song.wordTimestamps ? { wordTimestamps: song.wordTimestamps } : {}),
        ...(streamPlan && planChanged ? { providerCompositionPlan: streamPlan } : {}),
        ...finetuneMetadata(deps),
      };
      return { audio, metadata, streamMetrics };
    },
  );
}

/** Composes a plan that uses parts of another song. */
export function composeElevenLabsPlan(
  input: {
    requestId: string;
    generationMode: "inpaint" | "referenceConditioning";
    compositionPlan: CompositionPlan;
    sourceSongId: string;
  },
  deps: ElevenLabsComposeDeps,
): Promise<MusicGenerationResult> {
  const { compositionPlan, generationMode } = input;
  return requestElevenLabs(
    `${ELEVENLABS_MUSIC_URL}?output_format=${ELEVENLABS_MUSIC_OUTPUT_FORMAT}`,
    {
      headers: { "Content-Type": "application/json" },
      body: composeBody({ composition_plan: toElevenLabsCompositionPlan(compositionPlan) }, deps),
    },
    {
      mode: "compose",
      timeoutMs: calculateComposeTimeoutMs(getCompositionPlanTotalDurationMs(compositionPlan)),
    },
    deps,
    async (response, signal) => {
      const audio = await readElevenLabsBytes(response, {
        maxBytes: deps.maxAudioBytes ?? DEFAULT_MAX_AUDIO_BYTES,
        signal,
        externalSignal: deps.signal,
      });
      const metadata: MusicGenerationSuccessMetadata = {
        clientRequestId: input.requestId,
        generationMode,
        submittedCompositionPlan: compositionPlan,
        sourceProviderSongId: input.sourceSongId,
        ...extractMusicGenerationResponseMetadata(response.headers),
        ...finetuneMetadata(deps),
      };
      if (generationMode === "inpaint" && !metadata.providerSongId) {
        throw new MusicGenerationError(
          "ElevenLabs inpainting succeeded but did not return a reusable song ID.",
        );
      }
      return { audio, metadata };
    },
  );
}

async function readJson(
  response: Response,
  signal: AbortSignal,
  externalSignal: AbortSignal | undefined,
  invalidMessage: string,
): Promise<unknown> {
  try {
    return await readResponseJsonWithAbort(response, signal, externalSignal);
  } catch (error) {
    if (error instanceof MusicCancelledError || error instanceof MusicGenerationError) {
      throw error;
    }
    throw new MusicGenerationError(invalidMessage);
  }
}

/** Turns a prompt into a plan to look over and change before it is composed. */
export function draftElevenLabsPlan(
  input: { prompt: string; musicLengthMs: number; sourceCompositionPlan?: CompositionPlan },
  deps: ElevenLabsDeps,
): Promise<CompositionPlan> {
  const invalidMessage = "ElevenLabs returned an invalid composition plan.";
  return requestElevenLabs(
    `${ELEVENLABS_MUSIC_URL}/plan`,
    {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: input.prompt,
        music_length_ms: input.musicLengthMs,
        model_id: ELEVENLABS_MUSIC_MODEL_ID,
        ...(input.sourceCompositionPlan
          ? { source_composition_plan: toElevenLabsCompositionPlan(input.sourceCompositionPlan) }
          : {}),
      }),
    },
    { mode: "plan", timeoutMs: calculatePlanDraftTimeoutMs(input.musicLengthMs) },
    deps,
    async (response, signal) => {
      const mapped = tryMapElevenLabsCompositionPlanBody(
        await readJson(response, signal, deps.signal, invalidMessage),
      );
      if (!mapped.ok) throw new MusicGenerationError(invalidMessage);
      return mapped.plan;
    },
  );
}

function sanitizeSongId(value: unknown): string | undefined {
  return typeof value === "string" ? value.trim().slice(0, 128) || undefined : undefined;
}

/** Uploads a recording, which costs money, and returns the song ID to edit it by. */
export function uploadElevenLabsSong(
  { bytes, mimeType, filename }: { bytes: Uint8Array; mimeType: string; filename: string },
  deps: ElevenLabsDeps,
): Promise<string> {
  const body = new FormData();
  body.append("file", new Blob([Buffer.from(bytes)], { type: mimeType }), filename);
  return requestElevenLabs(
    `${ELEVENLABS_MUSIC_URL}/upload`,
    { body },
    { mode: "compose", timeoutMs: calculateMusicUploadTimeoutMs(bytes.byteLength) },
    deps,
    async (response, signal) => {
      const uploaded = (await readJson(
        response,
        signal,
        deps.signal,
        "ElevenLabs upload returned an invalid response.",
      )) as { song_id?: unknown; songId?: unknown } | null;
      const songId =
        sanitizeSongId(uploaded?.song_id) ??
        sanitizeSongId(uploaded?.songId) ??
        extractMusicGenerationResponseMetadata(response.headers).providerSongId;
      if (!songId) {
        throw new MusicGenerationError(
          "ElevenLabs upload succeeded but did not return a song ID.",
        );
      }
      return songId;
    },
  );
}
