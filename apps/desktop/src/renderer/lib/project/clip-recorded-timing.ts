import type { ClipId, Project } from "./types";

/** The project with one audio clip as it was recorded, its hits not moved. */
export function withRecordedTiming(project: Project, clipId: ClipId): Project {
  return {
    ...project,
    tracks: project.tracks.map((track) =>
      track.kind === "audio" && track.clips.some(({ id }) => id === clipId)
        ? {
            ...track,
            clips: track.clips.map((clip) =>
              clip.id === clipId ? { ...clip, timing: undefined } : clip,
            ),
          }
        : track,
    ),
  };
}
