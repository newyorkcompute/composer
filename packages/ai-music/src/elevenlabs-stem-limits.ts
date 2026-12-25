/** Most bytes of the ZIP with the stems. */
export const MAX_STEM_ZIP_BYTES = 100 * 1024 * 1024;

/** ElevenLabs makes six stems at most, so this leaves room for more. */
export const MAX_STEM_COUNT = 8;

export const MAX_STEM_BYTES = 64 * 1024 * 1024;
export const MAX_STEMS_TOTAL_BYTES = 100 * 1024 * 1024;

/** Audio hardly gets smaller in a ZIP, so a file that grows more than this is a zip bomb. */
export const MAX_STEM_COMPRESSION_RATIO = 100;

export const MAX_STEM_LABEL_LENGTH = 64;
