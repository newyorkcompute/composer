import type { Project } from "@composer/song";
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

  return target;
}

export function resolveStemSeparationClipId(input: {
  explicitClipId?: string;
  attachedTarget: AudioStemSeparationTarget | null;
  selectedClipIds: readonly string[];
}): string | undefined {
  if (input.explicitClipId) {
    return input.explicitClipId;
  }
  if (input.attachedTarget) {
    return input.attachedTarget.clipId;
  }
  if (input.selectedClipIds.length === 1) {
    return input.selectedClipIds[0];
  }
  return undefined;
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
