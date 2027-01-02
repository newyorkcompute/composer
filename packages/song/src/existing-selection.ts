import type { AudioClip, MidiClip, Project, Selection } from "./types";

/** The selection without the clips and notes that an edit took out of the song. */
export function existingSelection({
  selection,
  tracks,
}: Pick<Project, "selection" | "tracks">): Selection {
  const { clipIds, noteIds } = selection;
  if (clipIds.length === 0 && noteIds.length === 0) return selection;

  const clips = tracks.flatMap((track): readonly (AudioClip | MidiClip)[] => track.clips);
  const existing = new Set<string>(clips.map(({ id }) => id));
  if (noteIds.length > 0) {
    for (const clip of clips) {
      if ("notes" in clip) for (const { id } of clip.notes) existing.add(id);
    }
  }
  if ([...clipIds, ...noteIds].every((id) => existing.has(id))) return selection;
  return {
    ...selection,
    clipIds: clipIds.filter((id) => existing.has(id)),
    noteIds: noteIds.filter((id) => existing.has(id)),
  };
}
