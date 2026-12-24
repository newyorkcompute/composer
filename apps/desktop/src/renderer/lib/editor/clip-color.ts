import type { ClipId, Project, ProjectPatch, TrackId } from "@composer/song";
import { SECTION_COLOR_SWATCHES } from "@composer/song/section-edit";

/** Arrangement clip / loop color swatches (same palette as sections). */
export const CLIP_COLOR_SWATCHES = SECTION_COLOR_SWATCHES;

export function locateClipTrack(
  project: Project,
  clipId: ClipId,
): { trackId: TrackId } | null {
  for (const track of project.tracks) {
    if (track.clips.some((clip) => clip.id === clipId)) {
      return { trackId: track.id };
    }
  }
  return null;
}

export function buildSetClipColorPatches(
  project: Project,
  trackId: TrackId,
  clipId: ClipId,
  color: string | null,
): ProjectPatch[] {
  const targetIds =
    project.selection.clipIds.includes(clipId) && project.selection.clipIds.length > 1
      ? project.selection.clipIds
      : [clipId];

  const patches: ProjectPatch[] = [];
  for (const id of targetIds) {
    const location = id === clipId ? { trackId } : locateClipTrack(project, id);
    if (!location) continue;
    patches.push({
      type: "setClipColor",
      trackId: location.trackId,
      clipId: id,
      color,
    });
  }
  return patches;
}