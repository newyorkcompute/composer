import { barBeats } from "@composer/desktop/shared/time-signature";
import type { BarRange } from "@/lib/project";
import type { AudioClip, Project } from "@/lib/project";

export interface AudioAnalysisSourceSnapshot {
  clipId: string;
  assetPath: string;
  startBeat: number;
  durationBeats: number;
  sourceOffsetBeats: number;
  isReversed: boolean;
  tempoBpm: number;
  beatsPerBar: number;
  barRange: BarRange | null;
}

export function captureAudioAnalysisSourceSnapshot(
  clip: AudioClip,
  project: Project,
  barRange: BarRange | null | undefined,
): AudioAnalysisSourceSnapshot {
  return {
    clipId: clip.id,
    assetPath: clip.assetPath,
    startBeat: clip.startBeat,
    durationBeats: clip.durationBeats,
    sourceOffsetBeats: clip.sourceOffsetBeats ?? 0,
    isReversed: clip.reversedFromBeats !== undefined,
    tempoBpm: project.tempo,
    beatsPerBar: barBeats(project.timeSignature),
    barRange: barRange ?? null,
  };
}

function barRangesEqual(a: BarRange | null, b: BarRange | null): boolean {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  return a.startBar === b.startBar && a.endBar === b.endBar;
}

export function audioAnalysisSourceSnapshotMatches(
  snapshot: AudioAnalysisSourceSnapshot,
  clip: AudioClip,
  project: Project,
  barRange: BarRange | null | undefined,
): boolean {
  return (
    snapshot.clipId === clip.id &&
    snapshot.assetPath === clip.assetPath &&
    snapshot.startBeat === clip.startBeat &&
    snapshot.durationBeats === clip.durationBeats &&
    snapshot.sourceOffsetBeats === (clip.sourceOffsetBeats ?? 0) &&
    snapshot.isReversed === (clip.reversedFromBeats !== undefined) &&
    snapshot.tempoBpm === project.tempo &&
    snapshot.beatsPerBar === barBeats(project.timeSignature) &&
    barRangesEqual(snapshot.barRange, barRange ?? null)
  );
}
