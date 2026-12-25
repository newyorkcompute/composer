/** Minimum span for an ElevenLabs audio-reference range (ms). */
export const MIN_AUDIO_REFERENCE_RANGE_MS = 50;

/** Minimum replacement / generation chunk duration (ms). */
export const MIN_INPAINT_REPLACEMENT_MS = 3_000;

/** Maximum generation chunk duration (ms). */
export const MAX_GENERATION_CHUNK_MS = 120_000;

export const MUSIC_INPAINT_CONFIRMATION_MESSAGE =
  "Inpainting this clip requires uploading the source audio to ElevenLabs. The upload is paid and irreversible even if later compose is cancelled. ElevenLabs may reject the upload for copyright screening. After a successful Apply, the new song ID is stored so future edits can skip upload. Set confirmUploadCost to true after the user agrees.";
