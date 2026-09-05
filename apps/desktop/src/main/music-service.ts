import {
  assertImportFileSize,
  ImportSizeError,
  MAX_IMPORT_FILE_BYTES,
} from "@composer/desktop/shared/import-limits";
import { tryMapElevenLabsCompositionPlanBody } from "@composer/desktop/shared/music-composition-plan-mapping";
import {
  MusicGenerationError,
  musicProviderFailureDetailsFromDiagnostics,
} from "@composer/desktop/shared/music-generation-failure";
import { MusicCancelledError } from "@composer/desktop/shared/music-errors";
import {
  formatMusicProviderErrorMessage,
  parseMusicProviderDiagnostics,
  redactApiKey,
  type MusicProviderDiagnostics,
} from "@composer/desktop/shared/music-provider-diagnostics";
import {
  calculateRetryDelayMs,
  MAX_RETRY_TOTAL_DELAY_MS,
  shouldRetryCompose,
  shouldRetryPlanDraft,
  type RetryDelayDeps,
} from "@composer/desktop/shared/music-retry-policy";
import {
  musicGenerationRequestSchema,
  musicPlanRequestSchema,
  type CompositionPlan,
  type MusicGenerationRequest,
  type MusicPlanRequest,
} from "@composer/desktop/shared/music-generation-schema";
import {
  extractMusicGenerationResponseMetadata,
  type MusicGenerationSuccessMetadata,
} from "@composer/desktop/shared/music-generation-provenance";
import {
  calculateComposeTimeoutMs,
  calculatePlanDraftTimeoutMs,
  getComposeAudioDurationMs,
} from "@composer/desktop/shared/music-timeout-policy";

export interface MusicGenerationResult {
  audio: Uint8Array;
  metadata: MusicGenerationSuccessMetadata;
}

const MUSIC_MODEL_ID = "music_v2" as const;
const MUSIC_OUTPUT_FORMAT = "mp3_48000_192" as const;
const ELEVENLABS_MUSIC_URL = "https://api.elevenlabs.io/v1/music";
const ELEVENLABS_MUSIC_PLAN_URL = "https://api.elevenlabs.io/v1/music/plan";

export { MusicGenerationError } from "@composer/desktop/shared/music-generation-failure";

export class MusicNotConfiguredError extends Error {
  constructor() {
    super("ELEVENLABS_API_KEY is not configured");
    this.name = "MusicNotConfiguredError";
  }
}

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
};

class MusicProviderResponseError extends Error {
  constructor(readonly diagnostics: MusicProviderDiagnostics) {
    super(`ElevenLabs returned HTTP ${diagnostics.status}.`);
    this.name = "MusicProviderResponseError";
  }
}

function getApiKey(env: MusicServiceEnvironment | undefined): string | null {
  const apiKey = env?.ELEVENLABS_API_KEY ?? process.env.ELEVENLABS_API_KEY;
  const trimmed = apiKey?.trim();
  return trimmed ? trimmed : null;
}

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

function throwIfMusicCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new MusicCancelledError();
  }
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
    return new MusicGenerationError(
      formatMusicProviderErrorMessage(error.diagnostics),
      musicProviderFailureDetailsFromDiagnostics(error.diagnostics),
    );
  }
  if (error instanceof Error) {
    const message = redactApiKey(error.message, apiKey);
    if (message !== error.message) {
      return new MusicGenerationError("ElevenLabs music generation failed.");
    }
  }
  return new MusicGenerationError("ElevenLabs music generation failed.");
}

async function defaultSleep(
  ms: number,
  signal?: AbortSignal,
): Promise<void> {
  throwIfMusicCancelled(signal);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      cleanup();
      reject(new MusicCancelledError());
    };
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

type MusicFetchMode = "compose" | "plan";

export type MusicFetchAbortHandle = {
  signal: AbortSignal;
  dispose: () => void;
};

export type MusicFetchSuccess = {
  response: Response;
  abort: MusicFetchAbortHandle;
};

function throwIfDeadlineExpired(deadlineMs: number, now: () => number): void {
  if (deadlineMs - now() <= 0) {
    throw new MusicGenerationError("ElevenLabs music generation timed out.");
  }
}

function throwIfConsumingAborted(
  abortSignal: AbortSignal,
  externalSignal?: AbortSignal,
): void {
  if (externalSignal?.aborted) {
    throw new MusicCancelledError();
  }
  if (abortSignal.aborted) {
    throw new MusicGenerationError("ElevenLabs music generation timed out.");
  }
}

export async function readResponseJsonWithAbort(
  response: Response,
  abortSignal: AbortSignal,
  externalSignal?: AbortSignal,
): Promise<unknown> {
  throwIfConsumingAborted(abortSignal, externalSignal);

  return await new Promise<unknown>((resolve, reject) => {
    let settled = false;
    const settle = (handler: () => void) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      handler();
    };

    const onAbort = () => {
      void response.body?.cancel().catch(() => {});
      if (externalSignal?.aborted) {
        settle(() => reject(new MusicCancelledError()));
        return;
      }
      settle(() =>
        reject(
          new MusicGenerationError("ElevenLabs music generation timed out."),
        ),
      );
    };

    const cleanup = () => {
      abortSignal.removeEventListener("abort", onAbort);
      externalSignal?.removeEventListener("abort", onAbort);
    };

    abortSignal.addEventListener("abort", onAbort);
    externalSignal?.addEventListener("abort", onAbort);

    void response.json().then(
      (body) => settle(() => resolve(body)),
      (error) => settle(() => reject(error)),
    );
  });
}

async function sleepBeforeRetry(
  options: {
    externalSignal?: AbortSignal;
    deadlineMs: number;
    now: () => number;
    sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
    attempt: number;
    retryAfterMs?: number;
    retryDelayDeps?: RetryDelayDeps;
  },
): Promise<number> {
  throwIfMusicCancelled(options.externalSignal);
  throwIfDeadlineExpired(options.deadlineMs, options.now);

  const remainingMs = options.deadlineMs - options.now();
  const requestedDelayMs = calculateRetryDelayMs(
    { attempt: options.attempt, retryAfterMs: options.retryAfterMs },
    options.retryDelayDeps,
  );
  const delayMs = Math.min(requestedDelayMs, remainingMs);
  if (remainingMs <= 0) {
    throw new MusicGenerationError("ElevenLabs music generation timed out.");
  }
  if (delayMs <= 0) {
    return 0;
  }

  await options.sleep(delayMs, options.externalSignal);
  return delayMs;
}

async function fetchMusicWithRetries(
  url: string,
  init: Omit<RequestInit, "signal">,
  options: {
    mode: MusicFetchMode;
    externalSignal?: AbortSignal;
    deadlineMs: number;
    fetchMusic: typeof fetch;
    apiKey: string;
    retryDelayDeps?: RetryDelayDeps;
    sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
    now?: () => number;
  },
): Promise<MusicFetchSuccess> {
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  let attempt = 0;
  let totalDelayMs = 0;

  while (true) {
    throwIfMusicCancelled(options.externalSignal);
    throwIfDeadlineExpired(options.deadlineMs, now);

    const remainingMs = options.deadlineMs - now();
    const { signal, dispose } = createFetchAbortSignal(
      options.externalSignal,
      remainingMs,
    );
    let retainAbort = false;

    try {
      const response = await options.fetchMusic(url, { ...init, signal });
      if (response.ok) {
        retainAbort = true;
        return { response, abort: { signal, dispose } };
      }

      throwIfMusicCancelled(options.externalSignal);
      let diagnostics: MusicProviderDiagnostics;
      try {
        const errorBody = await readResponseJsonWithAbort(
          response,
          signal,
          options.externalSignal,
        );
        throwIfConsumingAborted(signal, options.externalSignal);
        diagnostics = parseMusicProviderDiagnostics(
          response.status,
          errorBody,
          response.headers,
          now(),
        );
      } catch (parseError) {
        throwIfConsumingAborted(signal, options.externalSignal);
        if (
          parseError instanceof MusicCancelledError ||
          parseError instanceof MusicGenerationError
        ) {
          throw parseError;
        }
        diagnostics = parseMusicProviderDiagnostics(
          response.status,
          undefined,
          response.headers,
          now(),
        );
      }

      attempt += 1;
      const shouldRetry =
        options.mode === "compose"
          ? shouldRetryCompose(response.status, attempt, totalDelayMs)
          : shouldRetryPlanDraft(
              response.status,
              undefined,
              attempt,
              totalDelayMs,
            );

      if (!shouldRetry) {
        throw new MusicProviderResponseError(diagnostics);
      }

      if (
        totalDelayMs + calculateRetryDelayMs(
          { attempt, retryAfterMs: diagnostics.retryAfterMs },
          options.retryDelayDeps,
        ) > MAX_RETRY_TOTAL_DELAY_MS
      ) {
        throw new MusicProviderResponseError(diagnostics);
      }

      const delayMs = await sleepBeforeRetry({
        externalSignal: options.externalSignal,
        deadlineMs: options.deadlineMs,
        now,
        sleep,
        attempt,
        retryAfterMs: diagnostics.retryAfterMs,
        retryDelayDeps: options.retryDelayDeps,
      });
      totalDelayMs += delayMs;
    } catch (error) {
      if (
        error instanceof MusicProviderResponseError ||
        error instanceof MusicCancelledError ||
        error instanceof MusicGenerationError
      ) {
        throw error;
      }

      attempt += 1;
      const shouldRetry =
        options.mode === "compose"
          ? false
          : shouldRetryPlanDraft(undefined, error, attempt, totalDelayMs);

      if (!shouldRetry) {
        throwMusicFetchError(error, options.externalSignal, options.apiKey);
      }

      if (
        totalDelayMs + calculateRetryDelayMs({ attempt }, options.retryDelayDeps) >
        MAX_RETRY_TOTAL_DELAY_MS
      ) {
        throwMusicFetchError(error, options.externalSignal, options.apiKey);
      }

      const delayMs = await sleepBeforeRetry({
        externalSignal: options.externalSignal,
        deadlineMs: options.deadlineMs,
        now,
        sleep,
        attempt,
        retryDelayDeps: options.retryDelayDeps,
      });
      totalDelayMs += delayMs;
    } finally {
      if (!retainAbort) {
        dispose();
      }
    }
  }
}

export async function collectMusicStream(
  stream: ReadableStream<Uint8Array>,
  maxBytes = MAX_IMPORT_FILE_BYTES,
  options?: {
    signal?: AbortSignal;
    externalSignal?: AbortSignal;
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

  assertImportFileSize(merged.byteLength);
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
          model_id: MUSIC_MODEL_ID,
        }),
      },
      {
        mode: "plan",
        externalSignal: deps.signal,
        deadlineMs,
        fetchMusic,
        apiKey,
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
    throwMusicFetchError(error, deps.signal, apiKey);
  }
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

  const fetchMusic = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  const deadlineMs =
    now() + calculateComposeTimeoutMs(getComposeAudioDurationMs(parsed));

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

  let disposeResponseAbort = () => {};

  try {
    const { response, abort } = await fetchMusicWithRetries(
      `${ELEVENLABS_MUSIC_URL}?output_format=${MUSIC_OUTPUT_FORMAT}`,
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
        apiKey,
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
    const metadata: MusicGenerationSuccessMetadata =
      "compositionPlan" in parsed
        ? {
            clientRequestId: parsed.requestId,
            generationMode: "compositionPlan",
            submittedCompositionPlan: parsed.compositionPlan,
            ...responseMetadata,
          }
        : {
            clientRequestId: parsed.requestId,
            generationMode: "prompt",
            providerPrompt: parsed.prompt,
            ...responseMetadata,
          };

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
    throwMusicFetchError(error, deps.signal, apiKey);
  } finally {
    disposeResponseAbort();
  }
}

export async function generateMusic(
  request: MusicGenerationRequest,
  deps: MusicServiceDeps = {},
): Promise<Uint8Array> {
  const result = await generateMusicDetailed(request, deps);
  return result.audio;
}
