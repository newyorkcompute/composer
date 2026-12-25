export const MAX_RETRY_ATTEMPTS = 4;
export const MAX_RETRY_TOTAL_DELAY_MS = 60_000;
export const RETRY_BASE_DELAY_MS = 1_000;
export const MAX_RETRY_DELAY_MS = 30_000;
export const MAX_RETRY_AFTER_MS = 120_000;

export type RetryDelayDeps = {
  random?: () => number;
};

export type RetryAttemptContext = {
  attempt: number;
  retryAfterMs?: number;
};

export function isRetryableComposeStatus(status: number): boolean {
  return status === 429;
}

export function isRetryablePlanDraftStatus(status: number): boolean {
  return status === 429 || status === 503;
}

export function isNonRetryableClientError(status: number): boolean {
  return status >= 400 && status < 500 && !isRetryablePlanDraftStatus(status);
}

export function isTransientNetworkError(error: unknown): boolean {
  if (error instanceof TypeError) {
    return true;
  }
  if (error instanceof Error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (
      code === "ECONNRESET" ||
      code === "ECONNREFUSED" ||
      code === "ETIMEDOUT" ||
      code === "ENOTFOUND" ||
      code === "EAI_AGAIN"
    ) {
      return true;
    }
    if (/network|socket|fetch failed/i.test(error.message)) {
      return true;
    }
  }
  return false;
}

export function parseRetryAfterMs(
  retryAfterHeader: string | null,
  nowMs = Date.now(),
): number | undefined {
  if (!retryAfterHeader?.trim()) {
    return undefined;
  }

  const trimmed = retryAfterHeader.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1_000, MAX_RETRY_AFTER_MS);
  }

  const retryAtMs = Date.parse(trimmed);
  if (!Number.isNaN(retryAtMs)) {
    return Math.min(Math.max(0, retryAtMs - nowMs), MAX_RETRY_AFTER_MS);
  }

  return undefined;
}

export function calculateExponentialBackoffDelayMs(
  attempt: number,
  deps: RetryDelayDeps = {},
): number {
  const random = deps.random ?? Math.random;
  const exponential = RETRY_BASE_DELAY_MS * 2 ** Math.max(0, attempt - 1);
  const capped = Math.min(exponential, MAX_RETRY_DELAY_MS);
  const jitter = 0.5 + random() * 0.5;
  return Math.round(capped * jitter);
}

export function calculateRetryDelayMs(
  context: RetryAttemptContext,
  deps: RetryDelayDeps = {},
): number {
  if (context.retryAfterMs !== undefined) {
    return Math.min(context.retryAfterMs, MAX_RETRY_DELAY_MS);
  }
  return calculateExponentialBackoffDelayMs(context.attempt, deps);
}

export function shouldRetryCompose(
  status: number,
  attempt: number,
  totalDelayMs: number,
): boolean {
  return (
    isRetryableComposeStatus(status) &&
    attempt < MAX_RETRY_ATTEMPTS &&
    totalDelayMs < MAX_RETRY_TOTAL_DELAY_MS
  );
}

export function shouldRetryPlanDraft(
  status: number | undefined,
  error: unknown,
  attempt: number,
  totalDelayMs: number,
): boolean {
  if (attempt >= MAX_RETRY_ATTEMPTS || totalDelayMs >= MAX_RETRY_TOTAL_DELAY_MS) {
    return false;
  }
  if (status !== undefined) {
    if (isNonRetryableClientError(status) && status !== 429) {
      return false;
    }
    return isRetryablePlanDraftStatus(status);
  }
  return isTransientNetworkError(error);
}
