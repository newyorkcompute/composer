import { playedClips } from "@composer/song/take-pieces";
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

interface ClipPass {
  samples: Float32Array;
  sampleRate: number;
  passBeats: Beat;
  /** Seconds of the file that play in one beat. */
  secondsPerBeat: number;
}

/** The part of its file that a clip plays, once if it loops, in the file's direction. */
export async function readClipPass(
  clip: AudioClip,
  tempoBpm: number,
  decodeSampleRate?: number,
): Promise<ClipPass> {
  const pass = await readMainTakePass(clip, tempoBpm, decodeSampleRate);
  if (!clip.takeParts) return pass;

  const { passBeats, sampleRate, secondsPerBeat } = pass;
  const pieces = playedClips([
    { ...clip, startBeat: 0, durationBeats: passBeats, loopLengthBeats: undefined },
  ]);
  const parts = await Promise.all(
    pieces.map((piece) => readMainTakePass(piece, tempoBpm, decodeSampleRate)),
  );
  const samples = new Float32Array(pass.samples.length);
  const samplesPerBeat = secondsPerBeat * sampleRate;
  const isReversed = clip.reversedFromBeats !== undefined;
  for (const [pieceIndex, { startBeat, durationBeats }] of pieces.entries()) {
    const part = parts[pieceIndex]!;
    const from = Math.round(
      (isReversed ? passBeats - startBeat - durationBeats : startBeat) * samplesPerBeat,
    );
    const until = Math.min(samples.length, from + Math.round(durationBeats * samplesPerBeat));
    // Takes can have been made at different tempos.
    const step = (part.secondsPerBeat * part.sampleRate) / samplesPerBeat;
    for (let index = from; index < until; index += 1) {
      samples[index] = part.samples[Math.round((index - from) * step)] ?? 0;
    }
  }
  return { ...pass, samples };
}

async function readMainTakePass(
  clip: AudioClip,
  tempoBpm: number,
  decodeSampleRate?: number,
): Promise<ClipPass> {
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
