import type { AudioClip, Project } from "@/lib/project";

export interface InpaintSourceSnapshot {
  clipId: string;
  trackId: string;
  assetPath: string;
  startBeat: number;
  durationBeats: number;
  sourceOffsetBeats: number;
  tempoBpm: number;
  beatsPerBar: number;
}

export function captureInpaintSourceSnapshot(
  clip: AudioClip,
  project: Project,
): InpaintSourceSnapshot {
  return {
    clipId: clip.id,
    trackId: clip.trackId,
    assetPath: clip.assetPath,
    startBeat: clip.startBeat,
    durationBeats: clip.durationBeats,
    sourceOffsetBeats: clip.sourceOffsetBeats ?? 0,
    tempoBpm: project.tempo,
    beatsPerBar: project.timeSignature.beatsPerBar,
  };
}

export function inpaintSourceSnapshotMatches(
  snapshot: InpaintSourceSnapshot,
  clip: AudioClip,
  project: Project,
): boolean {
  return (
    snapshot.clipId === clip.id &&
    snapshot.trackId === clip.trackId &&
    snapshot.assetPath === clip.assetPath &&
    snapshot.startBeat === clip.startBeat &&
    snapshot.durationBeats === clip.durationBeats &&
    snapshot.sourceOffsetBeats === (clip.sourceOffsetBeats ?? 0) &&
    snapshot.tempoBpm === project.tempo &&
    snapshot.beatsPerBar === project.timeSignature.beatsPerBar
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
