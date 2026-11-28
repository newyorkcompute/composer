import type { MidiClip, Project, TrackId } from "./types";

export type SelectedMidiClip = {
  clip: MidiClip;
  trackId: TrackId;
};

/**
 * When exactly one clip is selected and it lives on a MIDI track, return it.
 */
export function findSelectedMidiClip(project: Project): SelectedMidiClip | null {
  if (project.selection.clipIds.length !== 1) return null;
  const clipId = project.selection.clipIds[0];
  for (const track of project.tracks) {
    if (track.kind !== "midi") continue;
    const clip = track.clips.find((candidate) => candidate.id === clipId);
    if (clip) {
      return { clip, trackId: track.id };
    }
  }
  return null;
}