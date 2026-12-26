import { describe, expect, it } from "vitest";
import { EDITS, songWith, type Song } from "./song";

const notesBefore = (song: Song, track: keyof Song, step: number) =>
  song[track].flatMap((clip) => clip.notes).filter((note) => note.start < step);

describe("songWith", () => {
  it("leaves the bars outside an edit exactly as they were", () => {
    const before = songWith([]);
    const after = songWith(["break", "lift"]);

    expect(notesBefore(after, "drums", 32)).toEqual(notesBefore(before, "drums", 32));
    expect(notesBefore(after, "chords", 48)).toEqual(notesBefore(before, "chords", 48));
    expect(after.guitar).toEqual(before.guitar);
  });

  it("marks one clip for each edit and keeps every note inside its clip", () => {
    const song = songWith(EDITS.map((edit) => edit.id));
    const clips = Object.values(song).flat();

    expect(clips.flatMap((clip) => clip.madeBy ?? []).sort()).toEqual(["bass", "break", "lift"]);
    for (const clip of clips) {
      for (const note of clip.notes) {
        expect(note.start).toBeGreaterThanOrEqual(clip.fromBar * 8);
        expect(note.start + note.length).toBeLessThanOrEqual(clip.toBar * 8);
      }
    }
  });
});
