import { tryMapElevenLabsCompositionPlanBody } from "./music-composition-plan-mapping";
import type { CompositionPlan } from "@composer/song/composition-plan";
import type { MusicProviderFailureDetails } from "@composer/ai-music/errors";
import { parseRetryAfterMs } from "./music-retry-policy";

export const MAX_PROVIDER_ERROR_MESSAGE_LENGTH = 2_000;
export const MAX_PROMPT_SUGGESTION_LENGTH = 500;

export type MusicProviderDiagnostics = {
  status: number;
  requestId?: string;
  promptSuggestion?: string;
  compositionPlanSuggestion?: CompositionPlan;
  compositionPlanSuggestionUnusable?: boolean;
  retryAfterMs?: number;
};

function readRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object") {
    return undefined;
  }
  return value as Record<string, unknown>;
}

function readNestedValue(body: unknown, key: string): unknown {
  const record = readRecord(body);
  if (!record) {
    return undefined;
  }
  if (record[key] !== undefined) {
    return record[key];
  }
  return readRecord(record.detail)?.[key];
}

function sanitizeRequestId(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  return trimmed.slice(0, 128);
}

export function extractRequestIdFromHeaders(
  headers: Headers,
): string | undefined {
  return (
    sanitizeRequestId(headers.get("request-id")) ??
    sanitizeRequestId(headers.get("x-request-id"))
  );
}

export function extractRequestIdFromBody(body: unknown): string | undefined {
  return sanitizeRequestId(readNestedValue(body, "request_id"));
}

export function extractRequestId(
  body: unknown,
  headers: Headers,
): string | undefined {
  return (
    extractRequestIdFromHeaders(headers) ??
    extractRequestIdFromBody(body) ??
    undefined
  );
}

export function extractPromptSuggestion(body: unknown): string | undefined {
  const suggestion = readNestedValue(body, "prompt_suggestion");
  if (typeof suggestion !== "string") {
    return undefined;
  }
  const trimmed = suggestion.trim();
  if (!trimmed) {
    return undefined;
  }
  return trimmed.slice(0, MAX_PROMPT_SUGGESTION_LENGTH);
}

export function extractCompositionPlanSuggestion(body: unknown): {
  plan?: CompositionPlan;
  unusable?: boolean;
} {
  const raw = readNestedValue(body, "composition_plan_suggestion");
  if (raw === undefined) {
    return {};
  }
  const mapped = tryMapElevenLabsCompositionPlanBody(raw);
  if (mapped.ok) {
    return { plan: mapped.plan };
  }
  return { unusable: mapped.unusable };
}

export function parseMusicProviderDiagnostics(
  status: number,
  body: unknown,
  headers: Headers,
  nowMs = Date.now(),
): MusicProviderDiagnostics {
  const suggestion = extractCompositionPlanSuggestion(body);
  return {
    status,
    requestId: extractRequestId(body, headers),
    promptSuggestion: extractPromptSuggestion(body),
    compositionPlanSuggestion: suggestion.plan,
    compositionPlanSuggestionUnusable: suggestion.unusable,
    retryAfterMs: parseRetryAfterMs(headers.get("retry-after"), nowMs),
  };
}

function appendRequestId(message: string, requestId?: string): string {
  if (!requestId) {
    return message;
  }
  return `${message} (Request ID: ${requestId})`;
}

function appendRetryAfter(message: string, retryAfterMs?: number): string {
  if (retryAfterMs === undefined) {
    return message;
  }
  const seconds = Math.max(1, Math.ceil(retryAfterMs / 1_000));
  const unit = seconds === 1 ? "second" : "seconds";
  return `${message} Try again in ${seconds} ${unit}.`;
}

function truncateMessage(message: string): string {
  if (message.length <= MAX_PROVIDER_ERROR_MESSAGE_LENGTH) {
    return message;
  }
  return `${message.slice(0, MAX_PROVIDER_ERROR_MESSAGE_LENGTH - 1)}…`;
}

export function formatMusicProviderErrorMessage(
  diagnostics: MusicProviderDiagnostics,
): string {
  const {
    status,
    promptSuggestion,
    compositionPlanSuggestion,
    compositionPlanSuggestionUnusable,
    requestId,
    retryAfterMs,
  } = diagnostics;

  let message: string;
  if (status === 401 || status === 403) {
    message = "ElevenLabs API key is invalid or unauthorized.";
  } else if (status === 422) {
    if (compositionPlanSuggestion) {
      message = promptSuggestion
        ? `ElevenLabs rejected the composition plan. ${promptSuggestion}`
        : "ElevenLabs rejected the composition plan and provided a corrected suggestion.";
    } else if (compositionPlanSuggestionUnusable) {
      message = promptSuggestion
        ? `ElevenLabs rejected the composition plan. ${promptSuggestion} The provider returned a corrected plan that could not be applied automatically.`
        : "ElevenLabs rejected the composition plan. The provider returned a corrected plan that could not be applied automatically.";
    } else if (promptSuggestion) {
      message = `ElevenLabs rejected the music generation request. ${promptSuggestion}`;
    } else {
      message = "ElevenLabs rejected the music generation request.";
    }
  } else if (status === 429) {
    message = "ElevenLabs rate limit exceeded.";
  } else {
    message = "ElevenLabs music generation failed.";
  }

  message = appendRetryAfter(message, retryAfterMs);
  message = appendRequestId(message, requestId);
  return truncateMessage(message);
}

export function redactApiKey(message: string, apiKey: string): string {
  if (!apiKey) {
    return message;
  }
  return message.split(apiKey).join("[REDACTED]");
}

export function musicProviderFailureDetailsFromDiagnostics(
  diagnostics: MusicProviderDiagnostics,
): MusicProviderFailureDetails {
  return {
    requestId: diagnostics.requestId,
    promptSuggestion: diagnostics.promptSuggestion,
    compositionPlanSuggestion: diagnostics.compositionPlanSuggestion,
    retryAfterMs: diagnostics.retryAfterMs,
    compositionPlanSuggestionUnusable:
      diagnostics.compositionPlanSuggestionUnusable,
  };
}
