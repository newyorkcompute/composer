/** Minimum span for an ElevenLabs audio-reference range (ms). */
export const MIN_AUDIO_REFERENCE_RANGE_MS = 50;

/** Minimum replacement / generation chunk duration (ms). */
export const MIN_INPAINT_REPLACEMENT_MS = 3_000;

/** Maximum generation chunk duration (ms). */
export const MAX_GENERATION_CHUNK_MS = 120_000;

/** Maximum total composition-plan duration (ms). */
export const MAX_COMPOSITION_PLAN_TOTAL_MS = 600_000;

/** Minimum wall time for music upload (fetch + body). */
export const MIN_MUSIC_UPLOAD_TIMEOUT_MS = 60_000;

/** Upper bound for music upload wall time. */
export const MAX_MUSIC_UPLOAD_TIMEOUT_MS = 300_000;

/** Per-megabyte upload timeout buffer on top of a fixed floor. */
export const MUSIC_UPLOAD_TIMEOUT_MS_PER_MB = 15_000;

export const MUSIC_INPAINT_CONFIRMATION_MESSAGE =
  "Inpainting this clip requires uploading the source audio to ElevenLabs. The upload is paid and irreversible even if later compose is cancelled. ElevenLabs may reject the upload for copyright screening. After a successful Apply, the new song ID is stored so future edits can skip upload. Set confirmUploadCost to true after the user agrees.";

export function calculateMusicUploadTimeoutMs(fileSizeBytes: number): number {
  const megabytes = Math.max(1, Math.ceil(fileSizeBytes / (1024 * 1024)));
  const scaled =
    MIN_MUSIC_UPLOAD_TIMEOUT_MS + megabytes * MUSIC_UPLOAD_TIMEOUT_MS_PER_MB;
  return Math.min(MAX_MUSIC_UPLOAD_TIMEOUT_MS, scaled);
}
