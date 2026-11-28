import type { ClipId, Project, TrackId } from "@/lib/project";

export type BottomEditorKind = "midi" | "audio";

/**
 * Choose which bottom editor drawer to show from the current selection.
 * Prefers the selected clip's track kind; otherwise the selected track kind.
 * Defaults to MIDI when nothing relevant is selected.
 */
export function resolveBottomEditorKind(project: Project): BottomEditorKind {
  if (project.selection.clipIds.length >= 1) {
    const clipId = project.selection.clipIds[project.selection.clipIds.length - 1] as ClipId;
    for (const track of project.tracks) {
      if (track.clips.some((clip) => clip.id === clipId)) {
        if (track.kind === "aux") return "midi";
        return track.kind;
      }
    }
  }

  if (project.selection.trackIds.length >= 1) {
    const trackId = project.selection.trackIds[
      project.selection.trackIds.length - 1
    ] as TrackId;
    const track = project.tracks.find((candidate) => candidate.id === trackId);
    if (track) {
      if (track.kind === "aux") return "midi";
      return track.kind;
    }
  }

  return "midi";
}
