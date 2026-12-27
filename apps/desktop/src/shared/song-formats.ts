/** The kinds of file a whole song can be exported as. */
export const SONG_FORMATS = {
  wav: { label: "WAV", hint: "Full quality, everything you hear" },
  mp3: { label: "MP3", hint: "Small file that plays anywhere" },
  m4a: { label: "M4A", hint: "Small file for Apple apps and phones" },
  flac: { label: "FLAC", hint: "Full quality, smaller than WAV" },
} as const;

/** Also the file extension. */
export type SongFormat = keyof typeof SONG_FORMATS;

export const SONG_FORMAT_IDS = Object.keys(SONG_FORMATS) as SongFormat[];

export function isSongFormat(value: unknown): value is SongFormat {
  return typeof value === "string" && Object.hasOwn(SONG_FORMATS, value);
}
