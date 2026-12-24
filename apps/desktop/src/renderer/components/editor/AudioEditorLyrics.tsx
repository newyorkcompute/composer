"use client";

import { clipLyrics, type AudioClip } from "@composer/song";

/** The words sung in the take that is playing. */
export function AudioEditorLyrics({ clip }: { clip: AudioClip }) {
  const lyrics = clipLyrics(clip);
  if (!lyrics) return null;

  return (
    <section className="editor-audio-editor-lyrics" aria-label="Lyrics">
      <h2>Lyrics</h2>
      <p>{lyrics}</p>
    </section>
  );
}
