import type { Project } from "@/lib/project";
import type { AudioStemSeparationTarget } from "./audio-stem-separation-preview";
import { findAudioClipOnProject } from "./audio-inpaint-target";

/** Returns null when the stem-separation attachment should be cleared. */
export function reconcileAudioStemSeparationTarget(
  project: Project,
  target: AudioStemSeparationTarget,
): AudioStemSeparationTarget | null {
  const located = findAudioClipOnProject(project, target.clipId);
  if (!located || located.trackId !== target.trackId) {
    return null;
  }

  const { selection } = project;
  if (
    selection.clipIds.length > 0 &&
    !selection.clipIds.includes(target.clipId)
  ) {
    return null;
  }
  if (
    selection.trackIds.length > 0 &&
    !selection.trackIds.includes(target.trackId)
  ) {
    return null;
  }

  return target;
}

export function stemSeparationTargetMatchesClip(
  target: AudioStemSeparationTarget,
  clipId: string,
): boolean {
  return target.clipId === clipId;
}

export function stemSeparationTargetMatchesTrack(
  target: AudioStemSeparationTarget,
  trackId: string,
): boolean {
  return target.trackId === trackId;
}
