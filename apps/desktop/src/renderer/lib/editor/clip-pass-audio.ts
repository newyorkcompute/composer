import type { ClipTiming } from "@composer/song/clip-timing-schema";
import { mapFileBeatsToSeconds } from "@composer/desktop/shared/audio-clip-playback-timing";
import { isRetimed } from "@composer/song/clip-timing";
import { decodeMono } from "@/lib/audio/decode-mono";
import { retimeAudioBuffer } from "@/lib/audio/retime-audio-buffer";
import {
  forwardSourceOffsetBeats,
  sourceDurationForAudioClip,
  type AudioClip,
  type Beat,
} from "@composer/song";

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
  const { mono: recorded, sampleRate } = await decodeMono(
    clip.assetPath,
    decodeSampleRate,
  );
  const mono = isRetimed(clip.timing)
    ? await retimeMono(recorded, sampleRate, clip.timing)
    : recorded;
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

async function retimeMono(
  samples: Float32Array,
  sampleRate: number,
  timing: ClipTiming,
): Promise<Float32Array> {
  const buffer = new AudioBuffer({ length: samples.length, sampleRate });
  buffer.getChannelData(0).set(samples);
  return (await retimeAudioBuffer(buffer, timing)).getChannelData(0);
}
