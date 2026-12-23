import type { Project, Track } from "@/lib/project";

/** What the bottom panel shows for its track: the clip editor, or the track's devices. */
export type DetailView = "clip" | "devices";

/** The track the bottom panel is about: the selected clip's, or else the selected one. */
export function resolveDetailTrack(project: Project): Track | null {
  const { clipIds, trackIds } = project.selection;
  const clipTrack = project.tracks.find((track) =>
    track.clips.some((clip) => clip.id === clipIds.at(-1)),
  );
  return clipTrack ?? project.tracks.find((track) => track.id === trackIds.at(-1)) ?? null;
}
