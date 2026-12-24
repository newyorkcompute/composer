import { barBeats } from "@composer/desktop/shared/time-signature";
import type { InpaintClipContext } from "@composer/desktop/shared/music-inpaint-range";
import type { AudioClip, Project } from "@/lib/project";
import { toInpaintClipContext } from "./inpaint-selection";

export interface InpaintSourceSnapshot extends InpaintClipContext {
  assetPath: string;
  tempoBpm: number;
  beatsPerBar: number;
}

export function captureInpaintSourceSnapshot(
  clip: AudioClip,
  project: Project,
): InpaintSourceSnapshot {
  return {
    ...toInpaintClipContext(clip),
    assetPath: clip.assetPath,
    tempoBpm: project.tempo,
    beatsPerBar: barBeats(project.timeSignature),
  };
}

export function inpaintSourceSnapshotMatches(
  snapshot: InpaintSourceSnapshot,
  clip: AudioClip,
  project: Project,
): boolean {
  const current = toInpaintClipContext(clip);
  return (
    snapshot.clipId === current.clipId &&
    snapshot.trackId === current.trackId &&
    snapshot.assetPath === clip.assetPath &&
    snapshot.startBeat === current.startBeat &&
    snapshot.durationBeats === current.durationBeats &&
    snapshot.sourceOffsetBeats === current.sourceOffsetBeats &&
    snapshot.sourceSecondsPerBeat === current.sourceSecondsPerBeat &&
    snapshot.tempoBpm === project.tempo &&
    snapshot.beatsPerBar === barBeats(project.timeSignature)
  );
}

export function findAudioClipById(
  project: Project,
  clipId: string,
): AudioClip | undefined {
  for (const track of project.tracks) {
    if (track.kind !== "audio") continue;
    const clip = track.clips.find((candidate) => candidate.id === clipId);
    if (clip) return clip;
  }
  return undefined;
}
