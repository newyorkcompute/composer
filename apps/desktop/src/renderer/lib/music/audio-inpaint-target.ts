import { barRangesEqual } from "@composer/song/section-edit";
import { barBeats } from "@composer/song/time-signature";
import type { AudioClip, BarRange, Project, TrackId } from "@composer/song";
import type { AudioInpaintTarget } from "./audio-inpaint-preview";
import type { AudioReferenceConditioningTarget } from "./audio-reference-conditioning-preview";
import { resolveInpaintTargetForClip } from "./inpaint-selection";
import { resolveReferenceConditioningTargetForClip } from "./reference-conditioning-selection";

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

type ClipBarTarget = { trackId: TrackId; clipId: string; barRange: BarRange };

/**
 * Follows the selected bars while the target's clip is selected. Returns null
 * when the clip is gone from its track and the target should be cleared.
 */
function reconcileClipBarTarget<Target extends ClipBarTarget>(
  project: Project,
  target: Target,
  resolve: typeof resolveInpaintTargetForClip | typeof resolveReferenceConditioningTargetForClip,
): Target | null {
  const located = findAudioClipOnProject(project, target.clipId);
  if (located?.trackId !== target.trackId) return null;

  const { selection } = project;
  if (!selection.clipIds.includes(target.clipId) || !selection.barRange) return target;

  const synced = resolve({
    clip: located.clip,
    tempoBpm: project.tempo,
    beatsPerBar: barBeats(project.timeSignature),
    selectionBarRange: selection.barRange,
  });
  if (!synced || barRangesEqual(synced.barRange, target.barRange)) return target;
  return { ...target, barRange: synced.barRange };
}

export function reconcileAudioInpaintTarget(
  project: Project,
  target: AudioInpaintTarget,
): AudioInpaintTarget | null {
  return reconcileClipBarTarget(project, target, resolveInpaintTargetForClip);
}

export function reconcileAudioReferenceConditioningTarget(
  project: Project,
  target: AudioReferenceConditioningTarget,
): AudioReferenceConditioningTarget | null {
  return reconcileClipBarTarget(project, target, resolveReferenceConditioningTargetForClip);
}
