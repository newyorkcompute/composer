import { getCompositionPlanChunkDurationMs, type CompositionPlan } from "@composer/song/composition-plan";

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

/** Minimum wall time for music upload (fetch + body). */
export const MIN_MUSIC_UPLOAD_TIMEOUT_MS = 60_000;

/** Upper bound for music upload wall time. */
export const MAX_MUSIC_UPLOAD_TIMEOUT_MS = 300_000;

/** Per-megabyte upload timeout buffer on top of a fixed floor. */
export const MUSIC_UPLOAD_TIMEOUT_MS_PER_MB = 15_000;

export function calculateMusicUploadTimeoutMs(fileSizeBytes: number): number {
  const megabytes = Math.max(1, Math.ceil(fileSizeBytes / (1024 * 1024)));
  const scaled =
    MIN_MUSIC_UPLOAD_TIMEOUT_MS + megabytes * MUSIC_UPLOAD_TIMEOUT_MS_PER_MB;
  return Math.min(MAX_MUSIC_UPLOAD_TIMEOUT_MS, scaled);
}

/** Minimum wall time for stem separation (fetch + ZIP body). */
export const MIN_STEM_SEPARATION_TIMEOUT_MS = 120_000;

/** Upper bound for stem separation wall time. */
export const MAX_STEM_SEPARATION_TIMEOUT_MS = 900_000;

/** Per-megabyte timeout buffer on top of a fixed floor. */
export const STEM_SEPARATION_TIMEOUT_MS_PER_MB = 30_000;

export function calculateStemSeparationTimeoutMs(fileSizeBytes: number): number {
  const megabytes = Math.max(1, Math.ceil(fileSizeBytes / (1024 * 1024)));
  const scaled =
    MIN_STEM_SEPARATION_TIMEOUT_MS + megabytes * STEM_SEPARATION_TIMEOUT_MS_PER_MB;
  return Math.min(MAX_STEM_SEPARATION_TIMEOUT_MS, scaled);
}
