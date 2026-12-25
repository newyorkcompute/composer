import { tryMapElevenLabsCompositionPlanBody } from "./elevenlabs-plan";
import type { CompositionPlan } from "@composer/song/composition-plan";
import { MAX_PROVIDER_ID_LENGTH } from "@composer/song/music-generation-provenance";

const MAX_PROVIDER_ERROR_MESSAGE_LENGTH = 2_000;
const MAX_PROMPT_SUGGESTION_LENGTH = 4_000;

export type DetailedStreamProviderErrorDetails = {
  message: string;
  requestId?: string;
  promptSuggestion?: string;
  compositionPlanSuggestion?: CompositionPlan;
  compositionPlanSuggestionUnusable?: boolean;
  status?: number;
};

function readBoundedString(
  value: unknown,
  maxLength: number,
): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  return trimmed.slice(0, maxLength);
}

function readRequestId(value: unknown): string | undefined {
  return readBoundedString(value, MAX_PROVIDER_ID_LENGTH);
}

function readStatus(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isInteger(value) && value >= 100 && value <= 599) {
    return value;
  }
  if (typeof value === "string" && /^\d{3}$/.test(value.trim())) {
    return Number.parseInt(value.trim(), 10);
  }
  return undefined;
}

function readNestedRecord(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

function readMessageFromRecord(record: Record<string, unknown>): string | undefined {
  const direct =
    readBoundedString(record.message, MAX_PROVIDER_ERROR_MESSAGE_LENGTH) ??
    readBoundedString(record.error, MAX_PROVIDER_ERROR_MESSAGE_LENGTH) ??
    readBoundedString(record.description, MAX_PROVIDER_ERROR_MESSAGE_LENGTH);

  if (direct) {
    return direct;
  }

  const detail = readNestedRecord(record.detail);
  if (!detail) {
    return undefined;
  }

  return (
    readBoundedString(detail.message, MAX_PROVIDER_ERROR_MESSAGE_LENGTH) ??
    readBoundedString(detail.error, MAX_PROVIDER_ERROR_MESSAGE_LENGTH) ??
    readBoundedString(detail.description, MAX_PROVIDER_ERROR_MESSAGE_LENGTH) ??
    readBoundedString(detail.status, MAX_PROVIDER_ERROR_MESSAGE_LENGTH)
  );
}

function readPromptSuggestion(record: Record<string, unknown>): string | undefined {
  const direct = readBoundedString(record.prompt_suggestion, MAX_PROMPT_SUGGESTION_LENGTH)
    ?? readBoundedString(record.promptSuggestion, MAX_PROMPT_SUGGESTION_LENGTH);
  if (direct) {
    return direct;
  }
  const detail = readNestedRecord(record.detail);
  return detail
    ? readBoundedString(detail.prompt_suggestion, MAX_PROMPT_SUGGESTION_LENGTH)
      ?? readBoundedString(detail.promptSuggestion, MAX_PROMPT_SUGGESTION_LENGTH)
    : undefined;
}

function readCompositionPlanSuggestion(
  record: Record<string, unknown>,
): Pick<
  DetailedStreamProviderErrorDetails,
  "compositionPlanSuggestion" | "compositionPlanSuggestionUnusable"
> {
  const raw =
    record.composition_plan_suggestion
    ?? record.compositionPlanSuggestion
    ?? readNestedRecord(record.detail)?.composition_plan_suggestion
    ?? readNestedRecord(record.detail)?.compositionPlanSuggestion;

  if (!raw) {
    return {};
  }

  const mapped = tryMapElevenLabsCompositionPlanBody(raw);
  return mapped.ok
    ? { compositionPlanSuggestion: mapped.plan }
    : { compositionPlanSuggestionUnusable: mapped.unusable };
}

export function parseDetailedStreamProviderError(
  payload: unknown,
): DetailedStreamProviderErrorDetails {
  if (typeof payload === "string") {
    const message = readBoundedString(payload, MAX_PROVIDER_ERROR_MESSAGE_LENGTH);
    return {
      message: message ?? "ElevenLabs music generation failed.",
    };
  }

  const record = readNestedRecord(payload);
  if (!record) {
    return { message: "ElevenLabs music generation failed." };
  }

  return {
    message:
      readMessageFromRecord(record) ?? "ElevenLabs music generation failed.",
    requestId:
      readRequestId(record.request_id)
      ?? readRequestId(record.requestId)
      ?? readRequestId(readNestedRecord(record.detail)?.request_id)
      ?? readRequestId(readNestedRecord(record.detail)?.requestId),
    promptSuggestion: readPromptSuggestion(record),
    ...readCompositionPlanSuggestion(record),
    status:
      readStatus(record.status)
      ?? readStatus(readNestedRecord(record.detail)?.status),
  };
}
