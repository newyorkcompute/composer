import type { CompositionPlan } from "@composer/song/composition-plan";
import type { MusicGenerationRequest } from "./music-generation-schema";
import { getCompositionPlanChunkDurationMs } from "@composer/song/composition-plan";

/** Minimum wall time for compose (fetch + body stream). */
export const MIN_COMPOSE_TIMEOUT_MS = 90_000;

/** Upper bound for compose wall time across fetch, retries, and streaming. */
export const MAX_COMPOSE_TIMEOUT_MS = 900_000;

/** Audio-duration multiplier applied before buffering compose overhead. */
export const COMPOSE_TIMEOUT_AUDIO_RATIO = 1.5;

/** Fixed compose overhead buffer on top of scaled audio duration. */
export const COMPOSE_TIMEOUT_BUFFER_MS = 30_000;

/** Minimum wall time for plan drafting. */
export const MIN_PLAN_DRAFT_TIMEOUT_MS = 60_000;

/** Upper bound for plan drafting wall time. */
export const MAX_PLAN_DRAFT_TIMEOUT_MS = 180_000;

/** Gentle audio-duration multiplier for plan drafting. */
export const PLAN_DRAFT_TIMEOUT_AUDIO_RATIO = 0.05;

export function clampTimeoutMs(
  valueMs: number,
  minMs: number,
  maxMs: number,
): number {
  return Math.min(maxMs, Math.max(minMs, valueMs));
}

export function calculateComposeTimeoutMs(audioDurationMs: number): number {
  const scaled =
    audioDurationMs * COMPOSE_TIMEOUT_AUDIO_RATIO + COMPOSE_TIMEOUT_BUFFER_MS;
  return clampTimeoutMs(
    scaled,
    MIN_COMPOSE_TIMEOUT_MS,
    MAX_COMPOSE_TIMEOUT_MS,
  );
}

export function calculatePlanDraftTimeoutMs(musicLengthMs: number): number {
  const scaled =
    MIN_PLAN_DRAFT_TIMEOUT_MS +
    musicLengthMs * PLAN_DRAFT_TIMEOUT_AUDIO_RATIO;
  return clampTimeoutMs(
    scaled,
    MIN_PLAN_DRAFT_TIMEOUT_MS,
    MAX_PLAN_DRAFT_TIMEOUT_MS,
  );
}

export function getCompositionPlanTotalDurationMs(
  plan: CompositionPlan,
): number {
  return plan.chunks.reduce(
    (sum, chunk) => sum + getCompositionPlanChunkDurationMs(chunk),
    0,
  );
}

export function getComposeAudioDurationMs(
  request: MusicGenerationRequest,
): number {
  if ("compositionPlan" in request) {
    return getCompositionPlanTotalDurationMs(request.compositionPlan);
  }
  return request.musicLengthMs;
}
