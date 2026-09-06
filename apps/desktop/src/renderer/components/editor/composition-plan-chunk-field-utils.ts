import {
  MAX_PLAN_CHUNK_DURATION_MS,
  MIN_PLAN_CHUNK_DURATION_MS,
  parseDurationSecondsInput,
  parseStyleCsv,
  validateStyleCsvDraft,
  type PlanChunkFieldError,
  type PlanChunkValidation,
} from "@composer/desktop/shared/composition-plan-editor-model";
import type { EditablePlanChunk } from "@composer/desktop/shared/composition-plan-editor-model";

export function fieldError(
  validation: PlanChunkValidation | undefined,
  field: PlanChunkFieldError["field"],
): string | undefined {
  return validation?.errors.find((error) => error.field === field)?.message;
}

export function durationDraftError(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return "Duration is required.";
  }
  const durationMs = parseDurationSecondsInput(trimmed);
  if (durationMs == null) {
    return "Enter a valid duration in seconds.";
  }
  if (durationMs < MIN_PLAN_CHUNK_DURATION_MS || durationMs > MAX_PLAN_CHUNK_DURATION_MS) {
    return `Duration must be between ${MIN_PLAN_CHUNK_DURATION_MS / 1000}s and ${MAX_PLAN_CHUNK_DURATION_MS / 1000}s.`;
  }
  return null;
}

export function commitDurationDraft(
  chunk: EditablePlanChunk,
  value: string,
  onUpdate: (patch: Partial<EditablePlanChunk>) => void,
): boolean {
  const durationMs = parseDurationSecondsInput(value);
  if (durationMs == null || durationMs === chunk.durationMs) {
    return true;
  }
  onUpdate({ durationMs });
  return true;
}

export function commitPositiveStylesDraft(
  chunk: EditablePlanChunk,
  value: string,
  onUpdate: (patch: Partial<EditablePlanChunk>) => void,
): boolean {
  const parsed = parseStyleCsv(value);
  if (parsed.join("\0") === chunk.positiveStyles.join("\0")) {
    return true;
  }
  onUpdate({ positiveStyles: parsed });
  return true;
}

export function commitNegativeStylesDraft(
  chunk: EditablePlanChunk,
  value: string,
  onUpdate: (patch: Partial<EditablePlanChunk>) => void,
): boolean {
  const parsed = parseStyleCsv(value);
  const committed = chunk.negativeStyles ?? [];
  if (parsed.join("\0") === committed.join("\0")) {
    return true;
  }
  onUpdate({ negativeStyles: parsed });
  return true;
}

export { validateStyleCsvDraft };
