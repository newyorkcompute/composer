/** From https://acemusic.ai/api-docs/models/ */
export const ACE_MUSIC_MODEL_ID = "acemusic1.1-preview" as const;
/** ACE Music writes at least this much. Cut shorter parts out of it. */
export const ACE_MUSIC_MIN_MS = 30_000;
export const ACE_MUSIC_MAX_MS = 360_000;
/** ABC text, which is plain ASCII. */
export const ACE_MUSIC_MAX_SCORE_LENGTH = 200_000;
