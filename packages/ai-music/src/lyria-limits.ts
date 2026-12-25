/** From https://aistudio.google.com/docs/music-generation */
export const LYRIA_SONG_MODEL_ID = "lyria-4" as const;
/** Lyria returns about this much or more. Cut shorter parts out of it. */
export const LYRIA_SONG_MIN_MS = 45_000;
/** Longest audio Lyria accepts as an upload or returns. */
export const LYRIA_MAX_UPLOAD_MS = 300_000;
/** Shortest audio Lyria accepts as an upload. */
export const LYRIA_MIN_UPLOAD_MS = 3_000;
