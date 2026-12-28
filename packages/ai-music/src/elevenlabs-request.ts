import { toMusicConnectionError } from "./connection-error";
import { MusicCancelledError, MusicGenerationError } from "./errors";
import {
  formatMusicProviderErrorMessage,
  type MusicProviderDiagnostics,
  parseMusicProviderDiagnostics,
} from "./elevenlabs-diagnostics";
import {
  calculateRetryDelayMs,
  MAX_RETRY_TOTAL_DELAY_MS,
  type RetryDelayDeps,
  shouldRetryCompose,
  shouldRetryPlanDraft,
} from "./elevenlabs-retry";

function responseError(diagnostics: MusicProviderDiagnostics): MusicGenerationError {
  return new MusicGenerationError(formatMusicProviderErrorMessage(diagnostics), diagnostics);
}

/** Aborts when the caller cancels or the time is up. Call `dispose` when done. */
export function createFetchAbortSignal(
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

export function throwIfMusicCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new MusicCancelledError();
  }
}

/** An error that is safe to show: the original text could contain the API key. */
export function normalizeElevenLabsError(error: unknown): MusicGenerationError {
  if (error instanceof MusicGenerationError) return error;
  if (error instanceof DOMException && error.name === "AbortError") {
    return new MusicGenerationError("ElevenLabs music generation timed out.");
  }
  return (
    toMusicConnectionError(error, "ElevenLabs") ??
    new MusicGenerationError("ElevenLabs music generation failed.")
  );
}

function throwRequestError(
  error: unknown,
  externalSignal: AbortSignal | undefined,
): never {
  throwIfMusicCancelled(externalSignal);
  throw normalizeElevenLabsError(error);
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

/** Reads JSON, and stops waiting as soon as either signal aborts. */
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

/**
 * Sends a request and retries it when that is safe. A paid request ("compose") is
 * only retried after a 429, because ElevenLabs may have charged for any other.
 * The caller reads the response, then calls `abort.dispose()`.
 */
export async function fetchMusicWithRetries(
  url: string,
  init: Omit<RequestInit, "signal">,
  options: {
    mode: MusicFetchMode;
    externalSignal?: AbortSignal;
    deadlineMs: number;
    fetchMusic: typeof fetch;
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
        throw responseError(diagnostics);
      }

      if (
        totalDelayMs + calculateRetryDelayMs(
          { attempt, retryAfterMs: diagnostics.retryAfterMs },
          options.retryDelayDeps,
        ) > MAX_RETRY_TOTAL_DELAY_MS
      ) {
        throw responseError(diagnostics);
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
        throwRequestError(error, options.externalSignal);
      }

      if (
        totalDelayMs + calculateRetryDelayMs({ attempt }, options.retryDelayDeps) >
        MAX_RETRY_TOTAL_DELAY_MS
      ) {
        throwRequestError(error, options.externalSignal);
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
