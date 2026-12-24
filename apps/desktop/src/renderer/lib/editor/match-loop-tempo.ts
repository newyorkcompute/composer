import {
  analyzeGridDurationDrift,
  buildAudioClipAlignment,
  type AudioClipAlignment,
} from "@composer/song/audio-clip-alignment";
import { decodeMono } from "@/lib/audio/decode-mono";
import { detectKey, type KeyEstimate } from "@/lib/audio/key-detection";
import {
  detectLoopTempo,
  foldTempoToward,
  type LoopTempo,
} from "@/lib/audio/loop-tempo";
import { downsampleMono } from "@/lib/audio/waveform-peaks";
import { clampAudioClipFades } from "@/lib/editor/audio-clip-edit";
import type { AudioClip, Beat } from "@composer/song";
import { MAX_ANALYSIS_SAMPLE_RATE } from "@composer/desktop/shared/audio-analysis-schema";

/** Longer files are songs, not loops, even with a BPM in the name. */
const MAX_LOOP_SECONDS = 90;

export interface ImportedLoop {
  name: string;
  durationSeconds: number;
  tempo: LoopTempo;
  key: KeyEstimate | null;
}

export interface MatchedLoop {
  durationBeats: Beat;
  alignment: AudioClipAlignment;
}

/** Measure an imported loop, or null for anything that should stay as recorded. */
export async function readLoop(
  file: { name: string; assetPath: string; durationSeconds: number },
  beatsPerBar: number,
): Promise<ImportedLoop | null> {
  if (file.durationSeconds > MAX_LOOP_SECONDS) return null;
  const { mono, sampleRate, durationSeconds } = await decodeMono(file.assetPath);
  const { name } = file;
  const tempo = detectLoopTempo({ name, mono, sampleRate, durationSeconds }, beatsPerBar);
  if (!tempo) return null;
  const analysisRate = Math.min(sampleRate, MAX_ANALYSIS_SAMPLE_RATE);
  const key = await detectKey(downsampleMono(mono, sampleRate, analysisRate), analysisRate);
  return { name, durationSeconds, tempo, key };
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
  if (alignment?.mode !== "stretch" && alignment?.mode !== "keep") return null;
  const ratio = originalBeatsPerMatchedBeat(alignment, projectBpm);
  if (Math.abs(ratio - 1) <= 0.002) return null;
  return alignment.mode === "stretch" ? "original" : "match";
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
