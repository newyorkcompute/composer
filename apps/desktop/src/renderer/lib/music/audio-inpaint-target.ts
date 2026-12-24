import { barBeats } from "@composer/desktop/shared/time-signature";
import type { AudioClip, BarRange, Project, TrackId } from "@/lib/project";
import type { AudioInpaintTarget } from "./audio-inpaint-preview";
import { resolveInpaintTargetForClip } from "./inpaint-selection";

export function findAudioClipOnProject(
  project: Project,
  clipId: string,
): { trackId: TrackId; clip: AudioClip } | null {
  for (const track of project.tracks) {
    if (track.kind !== "audio") continue;
    const clip = track.clips.find((candidate) => candidate.id === clipId);
    if (clip) {
      return { trackId: track.id, clip };
    }
  }
  return null;
}

function barRangesEqual(
  left: BarRange | null | undefined,
  right: BarRange | null | undefined,
): boolean {
  if (!left || !right) return false;
  return left.startBar === right.startBar && left.endBar === right.endBar;
}

/** Returns null when the inpaint attachment should be cleared. */
export function reconcileAudioInpaintTarget(
  project: Project,
  target: AudioInpaintTarget,
): AudioInpaintTarget | null {
  const located = findAudioClipOnProject(project, target.clipId);
  if (!located || located.trackId !== target.trackId) {
    return null;
  }

  const { selection } = project;
  const targetClipSelected = selection.clipIds.includes(target.clipId);
  if (!targetClipSelected || !selection.barRange) {
    return target;
  }

  const synced = resolveInpaintTargetForClip({
    clip: located.clip,
    tempoBpm: project.tempo,
    beatsPerBar: barBeats(project.timeSignature),
    selectionBarRange: selection.barRange,
  });
  if (!synced) {
    return target;
  }

  if (barRangesEqual(synced.barRange, target.barRange)) {
    return target;
  }

  return {
    ...target,
    barRange: synced.barRange,
  };
}

export function inpaintTargetMatchesBarRange(
  target: AudioInpaintTarget,
  barRange: { startBar: number; endBar: number },
): boolean {
  return barRangesEqual(target.barRange, barRange);
}

export function inpaintTargetMatchesClip(
  target: AudioInpaintTarget,
  clipId: string,
): boolean {
  return target.clipId === clipId;
}
