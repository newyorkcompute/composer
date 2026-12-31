/**
 * Text from the song for the snapshot that a model reads: a name, a prompt or lyrics. Songs, samples
 * and plugins come from other people too, and a line break or a tag in a name could otherwise pass for
 * the rest of the snapshot, or for the user.
 */
export function quoteSongText(text: string): string {
  return JSON.stringify(text).replace(
    /[<>\u0085\u2028\u2029]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

/** An id as it is, for the tools to use. Composer's own are plain, but a song file can hold any text. */
export function formatSongId(id: string): string {
  return /^[\w:;|.-]+$/.test(id) ? id : quoteSongText(id);
}
