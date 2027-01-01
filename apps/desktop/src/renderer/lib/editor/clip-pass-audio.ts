import { playedClips } from "@composer/song/take-pieces";
import { mapFileBeatsToSeconds } from "@composer/desktop/shared/audio-clip-playback-timing";
import { clipTimingKey, isRetimed } from "@composer/song/clip-timing";
import { decodeMono, DEFAULT_SAMPLE_RATE } from "@/lib/audio/decode-mono";
import { getOrCreate } from "@/lib/audio/get-or-create";
import { retimeAudioBuffer } from "@/lib/audio/retime-audio-buffer";
import { stretchAudioBuffer } from "@/lib/audio/stretch-audio-buffer";
import {
  forwardSourceOffsetBeats,
  sourceDurationForAudioClip,
  type AudioClip,
  type Beat,
} from "@composer/song";

interface ClipPass {
  samples: Float32Array;
  sampleRate: number;
  passBeats: Beat;
  /** Seconds of the file that play in one beat. */
  secondsPerBeat: number;
}

/** Below this, a take is as fast as the others. */
const SAME_RATE_TOLERANCE = 1e-6;

/** The part of its file that a clip plays, once if it loops, in the file's direction. */
export async function readClipPass(
  clip: AudioClip,
  tempoBpm: number,
  decodeSampleRate?: number,
): Promise<ClipPass> {
  const passBeats = sourceDurationForAudioClip(clip);
  const secondsPerBeat = mapFileBeatsToSeconds(1, tempoBpm, clip.alignment);

  const files = new Map<string, Promise<Recording>>();
  const readPart = async (part: AudioClip): Promise<Recording> => {
    const { assetPath, alignment, timing } = part;
    // Takes can have been made at different tempos.
    const rate = mapFileBeatsToSeconds(1, tempoBpm, alignment) / secondsPerBeat;
    const key = JSON.stringify([assetPath, clipTimingKey(timing), rate]);
    const { mono, sampleRate } = await getOrCreate(files, key, () =>
      readRecording(part, rate, decodeSampleRate),
    );
    const start = forwardSourceOffsetBeats(part);
    const toSample = (beats: Beat) => Math.round(beats * secondsPerBeat * sampleRate);
    const end = start + sourceDurationForAudioClip(part);
    return { mono: mono.subarray(toSample(start), toSample(end)), sampleRate };
  };

  if (!clip.takeParts) {
    const { mono, sampleRate } = await readPart(clip);
    return { samples: mono, sampleRate, passBeats, secondsPerBeat };
  }

  const pieces = playedClips([
    { ...clip, startBeat: 0, durationBeats: passBeats, loopLengthBeats: undefined },
  ]);
  const parts = await Promise.all(pieces.map(readPart));
  const sampleRate = parts[0]?.sampleRate ?? decodeSampleRate ?? DEFAULT_SAMPLE_RATE;
  const toSample = (beats: Beat) => Math.round(beats * secondsPerBeat * sampleRate);
  const samples = new Float32Array(toSample(passBeats));
  const isReversed = clip.reversedFromBeats !== undefined;
  for (const [index, { startBeat, durationBeats }] of pieces.entries()) {
    const from = toSample(isReversed ? passBeats - startBeat - durationBeats : startBeat);
    samples.set(parts[index]!.mono.subarray(0, samples.length - from), from);
  }
  return { samples, sampleRate, passBeats, secondsPerBeat };
}

interface Recording {
  mono: Float32Array;
  sampleRate: number;
}

/** A clip's whole file with its timing edits, played `rate` times as fast at the same pitch. */
async function readRecording(
  { assetPath, timing }: AudioClip,
  rate: number,
  decodeSampleRate?: number,
): Promise<Recording> {
  const { mono, sampleRate } = await decodeMono(assetPath, decodeSampleRate);
  const isSameRate = Math.abs(rate - 1) < SAME_RATE_TOLERANCE;
  if (isSameRate && !isRetimed(timing)) return { mono, sampleRate };

  let buffer = new AudioBuffer({ length: mono.length, sampleRate });
  buffer.getChannelData(0).set(mono);
  if (isRetimed(timing)) buffer = await retimeAudioBuffer(buffer, timing);
  if (!isSameRate) buffer = await stretchAudioBuffer(buffer, rate, 0);
  return { mono: buffer.getChannelData(0), sampleRate };
}
