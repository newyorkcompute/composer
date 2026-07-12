import type { Project } from "@/lib/project";
import {
  composerProjectContextSchema,
  type ComposerProjectContext,
} from "@/lib/agent/schema";
import { buildMidiExcerpt } from "@/lib/agent/midi-excerpt";

export function buildCompactProjectContext(project: Project): ComposerProjectContext {
  const barRange = project.selection.barRange;
  return composerProjectContextSchema.parse({
    name: project.name,
    tempo: project.tempo,
    key: project.key,
    scale: project.scale,
    barRange,
    selectedTrackIds: [...project.selection.trackIds],
    tracks: project.tracks.map((track) => ({
      id: track.id,
      name: track.name,
      kind: track.kind,
      clipCount: track.clips.length,
    })),
    midiExcerpt: buildMidiExcerpt(project, barRange),
  });
}
