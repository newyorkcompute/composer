import type { Project } from "@/lib/project";

/**
 * Track whose instrument plays when auditioning pitches from the piano-roll keyboard.
 *
 * 1. MIDI clip's track when exactly one MIDI clip is selected (piano-roll focus).
 * 2. Otherwise the first selected track that is a MIDI track.
 * 3. Otherwise the first MIDI track in the arrangement.
 */
export function resolvePianoRollAuditionTrackId(
  project: Project,
  selectedClipTrackId: string | null,
): string | null {
  if (selectedClipTrackId) return selectedClipTrackId;

  for (const trackId of project.selection.trackIds) {
    const track = project.tracks.find((candidate) => candidate.id === trackId);
    if (track?.kind === "midi") return trackId;
  }

  return project.tracks.find((track) => track.kind === "midi")?.id ?? null;
}