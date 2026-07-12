import type { Project } from "@/lib/project";
import {
  composerProjectContextSchema,
  type ComposerProjectContext,
} from "@/lib/agent/schema";

export function buildCompactProjectContext(project: Project): ComposerProjectContext {
  return composerProjectContextSchema.parse({
    name: project.name,
    tempo: project.tempo,
    key: project.key,
    scale: project.scale,
    barRange: project.selection.barRange,
    selectedTrackIds: [...project.selection.trackIds],
    tracks: project.tracks.map((track) => ({
      id: track.id,
      name: track.name,
      kind: track.kind,
      clipCount: track.clips.length,
    })),
  });
}
