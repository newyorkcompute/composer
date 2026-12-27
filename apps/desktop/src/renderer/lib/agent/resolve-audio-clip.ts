import type { Project } from "@composer/song";
import { findAudioClipById } from "@/lib/music/find-audio-clip";

/** The clip a tool names, or else the only selected one if that is audio. */
export function resolveAudioClipId(project: Project, explicitClipId?: string): string | null {
  if (explicitClipId) return explicitClipId;
  const selected = project.selection.clipIds;
  if (selected.length !== 1) return null;
  return findAudioClipById(project, selected[0]!)?.id ?? null;
}
