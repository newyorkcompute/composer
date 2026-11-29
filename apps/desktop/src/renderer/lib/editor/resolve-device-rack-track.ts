import type { ClipId, Project, Track, TrackId } from "@/lib/project";

/**
 * Resolve which track's device rack to show from the current selection.
 * Prefers the selected clip's track, then the most recently selected track.
 */
export function resolveDeviceRackTrack(project: Project): Track | null {
  if (project.selection.clipIds.length >= 1) {
    const clipId = project.selection.clipIds[
      project.selection.clipIds.length - 1
    ] as ClipId;
    for (const track of project.tracks) {
      if (track.clips.some((clip) => clip.id === clipId)) {
        return track;
      }
    }
  }

  if (project.selection.trackIds.length >= 1) {
    const trackId = project.selection.trackIds[
      project.selection.trackIds.length - 1
    ] as TrackId;
    return project.tracks.find((candidate) => candidate.id === trackId) ?? null;
  }

  return null;
}
