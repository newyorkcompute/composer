import { mapFileBeatsToSeconds } from "@composer/desktop/shared/audio-clip-playback-timing";
import { decodeMono } from "@/lib/audio/decode-mono";
import {
  forwardSourceOffsetBeats,
  sourceDurationForAudioClip,
  type AudioClip,
  type Beat,
} from "@/lib/project";

/** The part of its file that a clip plays, once if it loops, in the file's direction. */
export async function readClipPass(
  clip: AudioClip,
  tempoBpm: number,
  decodeSampleRate?: number,
): Promise<{
  samples: Float32Array;
  sampleRate: number;
  passBeats: Beat;
  /** Seconds of the file that play in one beat. */
  secondsPerBeat: number;
}> {
  const { mono, sampleRate } = await decodeMono(clip.assetPath, decodeSampleRate);
  const toSample = (beats: Beat) =>
    Math.round(mapFileBeatsToSeconds(beats, tempoBpm, clip.alignment) * sampleRate);
  const passBeats = sourceDurationForAudioClip(clip);
  const start = forwardSourceOffsetBeats(clip);
  return {
    samples: mono.subarray(toSample(start), toSample(start + passBeats)),
    sampleRate,
    passBeats,
    secondsPerBeat: mapFileBeatsToSeconds(1, tempoBpm, clip.alignment),
  };
}
