import {
  analyzeGridDurationDrift,
  buildAudioClipAlignment,
  type AudioClipAlignment,
} from "@composer/desktop/shared/audio-clip-alignment";
import { decodeMono } from "@/lib/audio/decode-mono";
import {
  detectLoopTempo,
  foldTempoToward,
  type LoopTempo,
} from "@/lib/audio/loop-tempo";
import { clampAudioClipFades } from "@/lib/editor/audio-clip-edit";
import type { AudioClip, Beat } from "@/lib/project";

/** Longer files are songs, not loops, even with a BPM in the name. */
const MAX_LOOP_SECONDS = 90;

export interface MatchedLoop {
  durationBeats: Beat;
  alignment: AudioClipAlignment;
}

/** Fit an imported loop to the project tempo, or null to leave it as recorded. */
export async function matchLoopTempo(
  file: { name: string; assetPath: string; durationSeconds: number },
  projectBpm: number,
  beatsPerBar: number,
): Promise<MatchedLoop | null> {
  if (file.durationSeconds > MAX_LOOP_SECONDS) return null;
  const audio = await decodeMono(file.assetPath);
  const loop = detectLoopTempo({ name: file.name, ...audio }, beatsPerBar);
  return loop && alignLoop(loop, audio.durationSeconds, projectBpm);
}

export function alignLoop(
  loop: LoopTempo,
  durationSeconds: number,
  projectBpm: number,
): MatchedLoop {
  const { bpm, beats } = foldTempoToward(loop, projectBpm);
  const analysis = analyzeGridDurationDrift({
    sourceDurationBeats: (durationSeconds * projectBpm) / 60,
    requestedDurationBeats: (durationSeconds * bpm) / 60,
    tempoBpm: projectBpm,
  });
  return {
    durationBeats: beats,
    alignment: buildAudioClipAlignment("stretch", analysis, projectBpm),
  };
}

/** Project beats that one matched beat lasts at the loop's original speed. */
function originalBeatsPerMatchedBeat(
  alignment: AudioClipAlignment,
  projectBpm: number,
): number {
  return (alignment.sourceSecondsPerBeat * projectBpm) / 60;
}

/**
 * What the tempo toggle would do to a clip, or null when it does not apply. A
 * generated clip's alignment records how far its length drifted, not its tempo.
 */
export function tempoMatchToggle(
  clip: AudioClip,
  projectBpm: number,
): "original" | "match" | null {
  const { alignment, generationMetadata, otherTakes } = clip;
  // Changing the speed of one take would move it out of line with the others.
  if (generationMetadata || otherTakes) return null;
  if (alignment?.mode === "stretch") return "original";
  if (alignment?.mode !== "keep") return null;
  const ratio = originalBeatsPerMatchedBeat(alignment, projectBpm);
  return Math.abs(ratio - 1) > 0.002 ? "match" : null;
}

/** Switch a clip between its original speed and the project tempo, playing the same audio. */
export function toggleTempoMatch(
  clip: AudioClip,
  projectBpm: number,
  projectEndBeat: Beat,
): AudioClip {
  const toggle = tempoMatchToggle(clip, projectBpm);
  if (!clip.alignment || !toggle) return clip;
  const ratio = originalBeatsPerMatchedBeat(clip.alignment, projectBpm);
  const scale = toggle === "original" ? ratio : 1 / ratio;
  const scaled = <T extends number | undefined>(beats: T): T =>
    (beats === undefined ? beats : beats * scale) as T;

  const durationBeats = Math.min(
    scaled(clip.durationBeats),
    projectEndBeat - clip.startBeat,
  );
  const loopLengthBeats = scaled(clip.loopLengthBeats);

  return clampAudioClipFades({
    ...clip,
    alignment: {
      ...clip.alignment,
      mode: toggle === "original" ? "keep" : "stretch",
    },
    durationBeats,
    sourceOffsetBeats: scaled(clip.sourceOffsetBeats),
    reversedFromBeats: scaled(clip.reversedFromBeats),
    loopLengthBeats:
      loopLengthBeats !== undefined && loopLengthBeats < durationBeats
        ? loopLengthBeats
        : undefined,
    fadeInBeats: scaled(clip.fadeInBeats),
    fadeOutBeats: scaled(clip.fadeOutBeats),
    fadeInOffsetBeats: scaled(clip.fadeInOffsetBeats),
    fadeOutOffsetBeats: scaled(clip.fadeOutOffsetBeats),
    fadeOutAnchorBeats: scaled(clip.fadeOutAnchorBeats),
  });
}
