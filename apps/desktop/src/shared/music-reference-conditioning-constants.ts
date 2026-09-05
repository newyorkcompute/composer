import { MIN_AUDIO_REFERENCE_RANGE_MS } from "./music-inpaint-constants";

/** Maximum conditioning reference span (ms). */
export const MAX_CONDITIONING_REFERENCE_RANGE_MS = 30_000;

/** Minimum conditioning reference span (ms). */
export const MIN_CONDITIONING_REFERENCE_RANGE_MS = MIN_AUDIO_REFERENCE_RANGE_MS;

/** Minimum generated output duration for reference-conditioned compose (ms). */
export const MIN_REFERENCE_CONDITIONING_OUTPUT_MS = 3_000;

/** Maximum generated output duration for a single reference-conditioned chunk (ms). */
export const MAX_REFERENCE_CONDITIONING_OUTPUT_MS = 120_000;

export const MUSIC_REFERENCE_CONDITIONING_UPLOAD_CONFIRMATION_MESSAGE =
  "Conditioning on this clip requires uploading the source audio to ElevenLabs. The upload is a separate paid charge and is irreversible even if generation is later cancelled or fails. ElevenLabs may reject the upload for copyright screening or plan-tier limits. Generation is billed separately after upload. There is no text-only fallback. Set confirmUploadCost to true after the user agrees to the upload charge.";
