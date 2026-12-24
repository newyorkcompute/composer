import type { UIMessage } from "ai";
import { z } from "zod";

import {
  compositionPlanGenerationChunkSchema,
  compositionPlanSchema,
  getCompositionPlanChunkDurationMs,
  MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH,
  type CompositionPlan,
  type CompositionPlanGenerationChunk,
} from "@composer/song/composition-plan";

export const MAX_CHUNK_TEXT_LENGTH = MAX_COMPOSITION_PLAN_GENERATION_CHUNK_TEXT_LENGTH;

export const MIN_PLAN_CHUNK_DURATION_MS = 3_000;
export const MAX_PLAN_CHUNK_DURATION_MS = 120_000;
export const MIN_PLAN_TOTAL_DURATION_MS = 3_000;
export const MAX_PLAN_TOTAL_DURATION_MS = 600_000;
export const MIN_PLAN_CHUNKS = 1;
export const MAX_PLAN_CHUNKS = 30;
export const DEFAULT_NEW_CHUNK_DURATION_MS = 8_000;
export const MAX_STYLE_LENGTH = 200;
export const MAX_STYLES_PER_LIST = 50;

export type EditablePlanChunk = CompositionPlanGenerationChunk & {
  id: string;
};

export type CompositionPlanEditorSourceKind = "chat-draft" | "clip-plan";

export interface CompositionPlanEditorSession {
  sourceKey: string;
  sourceKind: CompositionPlanEditorSourceKind;
  chunks: EditablePlanChunk[];
  focusChunkId: string | null;
}

export interface DraftPlanSource {
  sourceKey: string;
  toolCallId: string;
  messageId: string;
  plan: CompositionPlan;
}

export interface PlanChunkFieldError {
  field: keyof CompositionPlanGenerationChunk | "durationSeconds";
  message: string;
}

export interface PlanChunkValidation {
  chunkId: string;
  chunkIndex: number;
  errors: PlanChunkFieldError[];
}

export interface PlanEditorValidation {
  chunkErrors: PlanChunkValidation[];
  planErrors: string[];
  isValid: boolean;
}

export type CompositionPlanEditorAction =
  | { type: "updateChunk"; chunkId: string; patch: Partial<CompositionPlanGenerationChunk> }
  | { type: "addChunk"; afterChunkId?: string }
  | { type: "duplicateChunk"; chunkId: string }
  | { type: "deleteChunk"; chunkId: string }
  | { type: "moveChunkUp"; chunkId: string }
  | { type: "moveChunkDown"; chunkId: string }
  | { type: "clearFocus" }
  | { type: "replaceFromPlan"; plan: CompositionPlan };

const generationOnlyCompositionPlanSchema = compositionPlanSchema.superRefine(
  (plan, ctx) => {
    for (const [index, chunk] of plan.chunks.entries()) {
      if (chunk.kind === "audioReference") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Audio reference chunks are not supported in the plan editor.",
          path: ["chunks", index],
        });
      }
    }
  },
);

let nextChunkId = 0;

function createChunkId(): string {
  nextChunkId += 1;
  return `plan-chunk-${nextChunkId}`;
}

export function resetCompositionPlanEditorIdsForTest(): void {
  nextChunkId = 0;
}

export function createEditableChunk(
  input: Partial<CompositionPlanGenerationChunk> & { text?: string } = {},
): EditablePlanChunk {
  return {
    id: createChunkId(),
    kind: "generation",
    text: input.text ?? "[Section]\n",
    durationMs: input.durationMs ?? DEFAULT_NEW_CHUNK_DURATION_MS,
    positiveStyles: input.positiveStyles ?? ["ambient"],
    negativeStyles: input.negativeStyles ?? [],
    ...(input.contextAdherence ? { contextAdherence: input.contextAdherence } : {}),
    ...(input.conditioningRef ? { conditioningRef: input.conditioningRef } : {}),
    ...(input.conditionStrength ? { conditionStrength: input.conditionStrength } : {}),
  };
}

export function getGenerationChunksFromPlan(
  plan: CompositionPlan,
): CompositionPlanGenerationChunk[] {
  const generationChunks: CompositionPlanGenerationChunk[] = [];
  for (const chunk of plan.chunks) {
    if (chunk.kind === "generation") {
      generationChunks.push(chunk);
    }
  }
  return generationChunks;
}

export function editableChunksFromPlan(plan: CompositionPlan): EditablePlanChunk[] {
  return getGenerationChunksFromPlan(plan).map((chunk) => ({
    ...chunk,
    negativeStyles: chunk.negativeStyles ?? [],
    id: createChunkId(),
  }));
}

function serializeEditableChunk(chunk: EditablePlanChunk): CompositionPlanGenerationChunk {
  return {
    kind: "generation",
    text: chunk.text,
    durationMs: chunk.durationMs,
    positiveStyles: chunk.positiveStyles,
    negativeStyles: chunk.negativeStyles ?? [],
    ...(chunk.contextAdherence ? { contextAdherence: chunk.contextAdherence } : {}),
    ...(chunk.conditioningRef ? { conditioningRef: chunk.conditioningRef } : {}),
    ...(chunk.conditionStrength ? { conditionStrength: chunk.conditionStrength } : {}),
  };
}

export function toCompositionPlan(chunks: readonly EditablePlanChunk[]): CompositionPlan {
  return compositionPlanSchema.parse({
    chunks: chunks.map(serializeEditableChunk),
  });
}

export function createEditorSession(input: {
  sourceKey: string;
  sourceKind: CompositionPlanEditorSourceKind;
  plan: CompositionPlan;
  focusChunkId?: string | null;
}): CompositionPlanEditorSession {
  return {
    sourceKey: input.sourceKey,
    sourceKind: input.sourceKind,
    chunks: editableChunksFromPlan(input.plan),
    focusChunkId: input.focusChunkId ?? null,
  };
}

export function planHasUnsupportedChunks(plan: CompositionPlan): boolean {
  return plan.chunks.some((chunk) => chunk.kind === "audioReference");
}

export function getPlanTotalDurationMs(
  chunks: readonly Pick<CompositionPlanGenerationChunk, "durationMs">[],
): number {
  return chunks.reduce((sum, chunk) => sum + chunk.durationMs, 0);
}

export function estimateBarsFromDurationMs(
  totalMs: number,
  tempo: number,
  beatsPerBar: number,
): number {
  if (totalMs <= 0 || tempo <= 0 || beatsPerBar <= 0) {
    return 0;
  }
  const msPerBar = (beatsPerBar * 60_000) / tempo;
  return totalMs / msPerBar;
}

export function formatDurationSeconds(durationMs: number): string {
  return (durationMs / 1000).toFixed(1);
}

export function parseDurationSecondsInput(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number.parseFloat(trimmed);
  if (!Number.isFinite(parsed)) return null;
  return Math.round(parsed * 1000);
}

export function parseStyleCsv(value: string): string[] {
  return value
    .split(",")
    .map((style) => style.trim())
    .filter((style) => style.length > 0);
}

export function validateStyleCsvDraft(value: string): string | null {
  if (!value.trim()) {
    return null;
  }
  const styles = parseStyleCsv(value);
  if (styles.length === 0 && value.includes(",")) {
    return "Enter at least one style.";
  }
  for (const style of styles) {
    if (style.length > MAX_STYLE_LENGTH) {
      return `Each style must be at most ${MAX_STYLE_LENGTH} characters.`;
    }
  }
  if (styles.length > MAX_STYLES_PER_LIST) {
    return `At most ${MAX_STYLES_PER_LIST} styles are allowed.`;
  }
  return null;
}

export function formatStyleCsv(styles: readonly string[]): string {
  return styles.join(", ");
}

function validateChunk(
  chunk: EditablePlanChunk,
  chunkIndex: number,
): PlanChunkValidation {
  const errors: PlanChunkFieldError[] = [];
  const parsed = compositionPlanGenerationChunkSchema.safeParse(serializeEditableChunk(chunk));

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = issue.path[0];
      if (field === "durationMs" || issue.path.includes("durationMs")) {
        errors.push({ field: "durationSeconds", message: issue.message });
      } else if (
        field === "text" ||
        field === "positiveStyles" ||
        field === "negativeStyles" ||
        field === "contextAdherence"
      ) {
        errors.push({ field, message: issue.message });
      } else {
        errors.push({ field: "text", message: issue.message });
      }
    }
  }

  return { chunkId: chunk.id, chunkIndex, errors };
}

export function validateEditorPlan(
  chunks: readonly EditablePlanChunk[],
): PlanEditorValidation {
  const chunkErrors = chunks.map((chunk, index) => validateChunk(chunk, index));
  const planErrors: string[] = [];

  if (chunks.length < MIN_PLAN_CHUNKS) {
    planErrors.push(`At least ${MIN_PLAN_CHUNKS} section is required.`);
  }
  if (chunks.length > MAX_PLAN_CHUNKS) {
    planErrors.push(`At most ${MAX_PLAN_CHUNKS} sections are allowed.`);
  }

  const totalMs = getPlanTotalDurationMs(chunks);
  if (totalMs < MIN_PLAN_TOTAL_DURATION_MS) {
    planErrors.push(
      `Total duration must be at least ${MIN_PLAN_TOTAL_DURATION_MS / 1000}s.`,
    );
  }
  if (totalMs > MAX_PLAN_TOTAL_DURATION_MS) {
    planErrors.push(
      `Total duration must be at most ${MAX_PLAN_TOTAL_DURATION_MS / 1000}s.`,
    );
  }

  const parsedPlan =
    chunkErrors.every((entry) => entry.errors.length === 0)
      ? compositionPlanSchema.safeParse({
          chunks: chunks.map(serializeEditableChunk),
        })
      : null;
  if (parsedPlan && !parsedPlan.success) {
    for (const issue of parsedPlan.error.issues) {
      if (issue.path[0] === "chunks") {
        continue;
      }
      planErrors.push(issue.message);
    }
  }

  const isValid =
    planErrors.length === 0 &&
    chunkErrors.every((entry) => entry.errors.length === 0);

  return { chunkErrors, planErrors, isValid };
}

function reorderChunks(
  chunks: readonly EditablePlanChunk[],
  fromIndex: number,
  toIndex: number,
): EditablePlanChunk[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= chunks.length ||
    toIndex >= chunks.length ||
    fromIndex === toIndex
  ) {
    return [...chunks];
  }
  const next = [...chunks];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function compositionPlanEditorReducer(
  state: CompositionPlanEditorSession,
  action: CompositionPlanEditorAction,
): CompositionPlanEditorSession {
  switch (action.type) {
    case "updateChunk": {
      const chunks = state.chunks.map((chunk) =>
        chunk.id === action.chunkId ? { ...chunk, ...action.patch } : chunk,
      );
      return { ...state, chunks };
    }
    case "addChunk": {
      if (state.chunks.length >= MAX_PLAN_CHUNKS) {
        return state;
      }
      const newChunk = createEditableChunk();
      const afterIndex =
        action.afterChunkId == null
          ? state.chunks.length - 1
          : state.chunks.findIndex((chunk) => chunk.id === action.afterChunkId);
      const insertIndex = afterIndex < 0 ? state.chunks.length : afterIndex + 1;
      const chunks = [...state.chunks];
      chunks.splice(insertIndex, 0, newChunk);
      return { ...state, chunks, focusChunkId: newChunk.id };
    }
    case "duplicateChunk": {
      if (state.chunks.length >= MAX_PLAN_CHUNKS) {
        return state;
      }
      const index = state.chunks.findIndex((chunk) => chunk.id === action.chunkId);
      if (index < 0) return state;
      const source = state.chunks[index];
      const duplicate: EditablePlanChunk = {
        ...source,
        id: createChunkId(),
      };
      const chunks = [...state.chunks];
      chunks.splice(index + 1, 0, duplicate);
      return { ...state, chunks, focusChunkId: duplicate.id };
    }
    case "deleteChunk": {
      if (state.chunks.length <= MIN_PLAN_CHUNKS) {
        return state;
      }
      const index = state.chunks.findIndex((chunk) => chunk.id === action.chunkId);
      if (index < 0) return state;
      const chunks = state.chunks.filter((chunk) => chunk.id !== action.chunkId);
      const focusChunkId =
        state.focusChunkId === action.chunkId
          ? chunks[Math.min(index, chunks.length - 1)]?.id ?? null
          : state.focusChunkId;
      return { ...state, chunks, focusChunkId };
    }
    case "moveChunkUp": {
      const index = state.chunks.findIndex((chunk) => chunk.id === action.chunkId);
      if (index <= 0) return state;
      return {
        ...state,
        chunks: reorderChunks(state.chunks, index, index - 1),
        focusChunkId: action.chunkId,
      };
    }
    case "moveChunkDown": {
      const index = state.chunks.findIndex((chunk) => chunk.id === action.chunkId);
      if (index < 0 || index >= state.chunks.length - 1) return state;
      return {
        ...state,
        chunks: reorderChunks(state.chunks, index, index + 1),
        focusChunkId: action.chunkId,
      };
    }
    case "clearFocus":
      return { ...state, focusChunkId: null };
    case "replaceFromPlan":
      return createEditorSession({
        sourceKey: state.sourceKey,
        sourceKind: state.sourceKind,
        plan: action.plan,
      });
    default:
      return state;
  }
}

function getToolNameFromPart(part: UIMessage["parts"][number]): string | null {
  if (part.type === "dynamic-tool") return part.toolName;
  if (part.type.startsWith("tool-")) return part.type.slice("tool-".length);
  return null;
}

function isToolPart(part: UIMessage["parts"][number]): boolean {
  return part.type === "dynamic-tool" || part.type.startsWith("tool-");
}

function readToolCallId(part: UIMessage["parts"][number]): string | null {
  if (!isToolPart(part) || !("toolCallId" in part)) {
    return null;
  }
  const toolCallId = part.toolCallId;
  return typeof toolCallId === "string" ? toolCallId : null;
}

function readToolOutput(part: UIMessage["parts"][number]): unknown {
  if (!isToolPart(part)) return undefined;
  if ("output" in part) return part.output;
  return undefined;
}

function readToolState(part: UIMessage["parts"][number]): string | null {
  if (!isToolPart(part) || !("state" in part)) {
    return null;
  }
  const state = part.state;
  return typeof state === "string" ? state : null;
}

const draftPlanToolOutputSchema = z
  .object({
    plan: z.unknown().optional(),
    status: z.string().optional(),
  })
  .passthrough();

function extractPlanFromToolOutput(output: unknown): CompositionPlan | null {
  const parsedOutput = draftPlanToolOutputSchema.safeParse(output);
  if (!parsedOutput.success) {
    return null;
  }
  const record = parsedOutput.data;
  if (record.status === "music-provider-error" || record.status === "cancelled") {
    return null;
  }
  if (record.plan === undefined) {
    return null;
  }
  const parsedPlan = compositionPlanSchema.safeParse(record.plan);
  return parsedPlan.success ? parsedPlan.data : null;
}

export function collectDraftCompositionPlanSourceKeys(
  messages: readonly UIMessage[],
): string[] {
  const keys: string[] = [];
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    for (const part of message.parts) {
      if (readToolState(part) !== "output-available") continue;
      if (getToolNameFromPart(part) !== "draftCompositionPlan") continue;
      const plan = extractPlanFromToolOutput(readToolOutput(part));
      const toolCallId = readToolCallId(part);
      if (plan && toolCallId) {
        keys.push(`chat:${toolCallId}`);
      }
    }
  }
  return keys;
}

export function extractLatestDraftCompositionPlan(
  messages: readonly UIMessage[],
): DraftPlanSource | null {
  for (let messageIndex = messages.length - 1; messageIndex >= 0; messageIndex -= 1) {
    const message = messages[messageIndex];
    if (message.role !== "assistant") continue;

    for (let partIndex = message.parts.length - 1; partIndex >= 0; partIndex -= 1) {
      const part = message.parts[partIndex];
      const state = readToolState(part);
      if (state !== "output-available") continue;

      const toolName = getToolNameFromPart(part);
      if (toolName !== "draftCompositionPlan") continue;

      const plan = extractPlanFromToolOutput(readToolOutput(part));
      if (!plan) continue;

      const toolCallId = readToolCallId(part);
      if (!toolCallId) continue;

      return {
        sourceKey: `chat:${toolCallId}`,
        toolCallId,
        messageId: message.id,
        plan,
      };
    }
  }

  return null;
}

export function validateGenerationOnlyPlan(plan: CompositionPlan): boolean {
  return generationOnlyCompositionPlanSchema.safeParse(plan).success;
}

export function getUnsupportedPlanMessage(plan: CompositionPlan): string | null {
  if (!planHasUnsupportedChunks(plan)) {
    return null;
  }
  const referenceCount = plan.chunks.filter(
    (chunk) => chunk.kind === "audioReference",
  ).length;
  return `This plan includes ${referenceCount} audio-reference section${
    referenceCount === 1 ? "" : "s"
  } that cannot be edited in the plan editor yet.`;
}

export interface PlanEditorMountSource {
  sourceKey: string;
  sourceKind: CompositionPlanEditorSourceKind;
  plan: CompositionPlan;
}

export type PlanEditorMountResult =
  | { ok: true; source: PlanEditorMountSource }
  | { ok: false; unsupportedMessage: string };

export function resolvePlanEditorMount(
  sourceKey: string,
  sourceKind: CompositionPlanEditorSourceKind,
  plan: CompositionPlan,
): PlanEditorMountResult {
  const unsupportedMessage = getUnsupportedPlanMessage(plan);
  if (unsupportedMessage) {
    return { ok: false, unsupportedMessage };
  }
  return { ok: true, source: { sourceKey, sourceKind, plan } };
}

export function exceedsPlacementBars(input: {
  startBar: number;
  estimatedBars: number;
  projectLengthBars: number;
  placementEndBar?: number;
}): boolean {
  const endBar = Math.ceil(input.startBar + input.estimatedBars);
  if (endBar > input.projectLengthBars) {
    return true;
  }
  if (
    input.placementEndBar != null &&
    endBar > input.placementEndBar
  ) {
    return true;
  }
  return false;
}

export function summarizePlanChunkDuration(
  chunk: CompositionPlanGenerationChunk,
): number {
  return getCompositionPlanChunkDurationMs(chunk);
}
