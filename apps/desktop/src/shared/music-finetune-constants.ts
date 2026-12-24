import { MAX_FINETUNE_ID_LENGTH } from "@composer/song/music-generation-provenance";

export const ELEVENLABS_MUSIC_FINETUNES_URL =
  "https://api.elevenlabs.io/v1/music/finetunes";

export const MIN_FINETUNE_NAME_LENGTH = 5;
export const MAX_FINETUNE_NAME_LENGTH = 200;
export const MAX_FINETUNE_GENRE_LENGTH = 200;
export const MAX_FINETUNE_TAG_COUNT = 20;
export const MAX_FINETUNE_TAG_LENGTH = 64;
export const MIN_FINETUNE_TRAINING_FILES = 1;
export const MAX_FINETUNE_TRAINING_FILES = 50;
export const MAX_FINETUNE_TRAINING_FILE_BYTES = 30 * 1024 * 1024;
/** Composer in-memory multipart upload cap (separate from provider duration limits). */
export const MAX_FINETUNE_COMPOSER_TOTAL_TRAINING_BYTES = 256 * 1024 * 1024;
export const MIN_FINETUNE_TRAINING_SECONDS = 10;
export const MAX_FINETUNE_TRAINING_SECONDS = 600;
/** Provider-validated total training duration cap (minutes). */
export const MAX_FINETUNE_TOTAL_TRAINING_MINUTES = 250;
export const MIN_FINETUNE_PAGE_SIZE = 1;
export const MAX_FINETUNE_PAGE_SIZE = 150;
export const DEFAULT_FINETUNE_PAGE_SIZE = 50;
/** ElevenLabs `finetune_strength` must be greater than 0 and at most 1. */
export const MIN_FINETUNE_STRENGTH = 0.05;
export const MAX_FINETUNE_STRENGTH = 1;
export const DEFAULT_FINETUNE_STRENGTH = 1;
export const FINETUNE_LIST_POLL_INTERVAL_MS = 10_000;
export const FINETUNE_SELECTION_STRENGTH_DEBOUNCE_MS = 400;
export const FINETUNE_PROFILE_VERIFICATION_TTL_MS = 30_000;
export const FINETUNE_REQUEST_TIMEOUT_MS = 60_000;
export const FINETUNE_CREATE_TIMEOUT_MS = 5 * 60_000;
export const MUSIC_FINETUNE_SELECTION_FILENAME = "music-finetune-selection.json";
export const MUSIC_FINETUNE_SELECTION_VERSION = 1;
export const MAX_FINETUNE_ID_LENGTH_EXPORT = MAX_FINETUNE_ID_LENGTH;

export const MUSIC_FINETUNE_CREATE_CONFIRMATION_MESSAGE =
  "Creating a sound profile uploads training audio to ElevenLabs for copyright screening and model training. " +
  "If screening or training fails, charges may not be refunded. Enterprise billing exceptions depend on your account. " +
  "Confirm that you own or have rights to all training audio.";

export const MUSIC_FINETUNE_OWNERSHIP_CONFIRMATION_MESSAGE =
  "Confirm that you own or have rights to all training audio before uploading.";

export function formatComposerTrainingByteCapMb(): number {
  return Math.round(MAX_FINETUNE_COMPOSER_TOTAL_TRAINING_BYTES / (1024 * 1024));
}

export const MUSIC_FINETUNE_TRAINING_DURATION_NOTE =
  `Up to ${MAX_FINETUNE_TRAINING_FILES} tracks, 10–600 seconds each, 30 MB per file. ` +
  `ElevenLabs validates up to ${MAX_FINETUNE_TOTAL_TRAINING_MINUTES} total minutes. ` +
  `Composer limits total upload size to ${formatComposerTrainingByteCapMb()} MB in memory.`;

export const MUSIC_FINETUNE_TYPICAL_TRAINING_NOTE =
  "Training usually takes 5–10 minutes after upload.";

export const MUSIC_FINETUNE_FEATURE_UNAVAILABLE_MESSAGE =
  "Sound Profiles are not available on your current ElevenLabs plan or API key permissions.";

export const FINETUNE_FAILURE_REASON_MESSAGES = {
  audio_processing_failed:
    "Training audio could not be processed. Check format, duration, and file integrity.",
  copyright_violation:
    "Training audio failed copyright screening. Use audio you own or have licensed.",
  training_failed:
    "Model training failed. Try again with different training audio or contact ElevenLabs support.",
} as const;

export const FINETUNE_STATUS_LABELS = {
  pending: "Pending",
  in_progress: "Training",
  completed: "Ready",
  failed: "Failed",
  blocked: "Blocked",
} as const;
