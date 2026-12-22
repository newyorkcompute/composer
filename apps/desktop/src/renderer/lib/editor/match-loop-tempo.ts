import {
  analyzeGridDurationDrift,
  buildAudioClipAlignment,
  MAX_ALIGNMENT_SOURCE_DURATION_SECONDS,
  type AudioClipAlignment,
} from "@composer/desktop/shared/audio-clip-alignment";
import { assetByteCache } from "@/lib/audio/asset-byte-cache";
import {
  detectLoopTempo,
  foldTempoToward,
  type LoopTempo,
} from "@/lib/audio/loop-tempo";
import { mergeChannelsToMono } from "@/lib/audio/waveform-peaks";
import { clampAudioClipFades } from "@/lib/editor/audio-clip-edit";
import type { AudioClip, Beat } from "@/lib/project";

/** Longer files are songs, not loops, and would hold up the import. */
const MAX_DECODED_SECONDS = 90;
const DECODE_SAMPLE_RATE = 44_100;

export interface MatchedLoop {
  durationBeats: Beat;
  alignment: AudioClipAlignment;
}

/** Fit an imported loop to the project tempo, or null to leave it as recorded. */
export async function matchLoopTempo(
  file: { name: string; assetPath: string; durationSeconds: number },
  projectBpm: number,
): Promise<MatchedLoop | null> {
  if (file.durationSeconds > MAX_ALIGNMENT_SOURCE_DURATION_SECONDS) return null;
  const audio =
    file.durationSeconds <= MAX_DECODED_SECONDS
      ? await decodeMono(file.assetPath)
      : {
          mono: new Float32Array(),
          sampleRate: DECODE_SAMPLE_RATE,
          durationSeconds: file.durationSeconds,
        };
  const loop = detectLoopTempo({ name: file.name, ...audio });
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

async function decodeMono(assetPath: string) {
  const bytes = await assetByteCache.fetchBytes(
    assetByteCache.getNamespace(),
    assetPath,
  );
  const context = new OfflineAudioContext(1, 1, DECODE_SAMPLE_RATE);
  const buffer = await context.decodeAudioData(bytes);
  return {
    mono: mergeChannelsToMono(
      Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
        buffer.getChannelData(channel),
      ),
    ),
    sampleRate: buffer.sampleRate,
    durationSeconds: buffer.duration,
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
  const { alignment, generationMetadata } = clip;
  if (generationMetadata) return null;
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
