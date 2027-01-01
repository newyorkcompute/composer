/** From https://platform.mureka.ai/docs/api/operations/post-v1-song-generate.html */
export const MUREKA_MODEL_ID = "mureka-9.6" as const;
/** Mureka writes at least this much. Cut shorter parts out of it. */
export const MUREKA_MIN_MS = 120_000;
export const MUREKA_MAX_MS = 300_000;
/** For the description of the music. Lyrics come on top. */
export const MUREKA_MAX_PROMPT_LENGTH = 1_024;
