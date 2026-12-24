import {
  mapFileBeatsToSeconds,
  resolveAudioClipStretchRate,
} from "@composer/desktop/shared/audio-clip-playback-timing";
import type { ClipTiming } from "@composer/song/clip-timing-schema";
import type { AudioClip } from "@composer/song";
import { clipTimingKey, isRetimed } from "@composer/song/clip-timing";
import { retimeAudioBuffer } from "./retime-audio-buffer";
import { stretchAudioBuffer } from "./stretch-audio-buffer";

/** What is done to a clip's file before it is played. The file itself never changes. */
export interface ClipAudioRender {
  /** 2 is twice as fast. */
  stretchRate: number;
  pitchSemitones: number;
  /** The file position that plays first when the audio runs backwards. */
  reversedFromSeconds: number | null;
  /** Hits that play earlier or later than they were recorded. */
  timing: ClipTiming | undefined;
}

/** The parts of a clip that decide how its audio is rendered. */
export type RenderedClipFields = Pick<
  AudioClip,
  "alignment" | "pitchSemitones" | "reversedFromBeats" | "timing"
>;

export const ORIGINAL_AUDIO: ClipAudioRender = {
  stretchRate: 1,
  pitchSemitones: 0,
  reversedFromSeconds: null,
  timing: undefined,
};

export function resolveClipAudioRender(
  clip: RenderedClipFields,
  tempoBpm: number,
): ClipAudioRender {
  return {
    stretchRate: resolveAudioClipStretchRate(clip.alignment, tempoBpm),
    pitchSemitones: clip.pitchSemitones ?? 0,
    reversedFromSeconds:
      clip.reversedFromBeats === undefined
        ? null
        : mapFileBeatsToSeconds(clip.reversedFromBeats, tempoBpm, clip.alignment),
    timing: isRetimed(clip.timing) ? clip.timing : undefined,
  };
}

/** Equal for clips that can share one rendered buffer of the same file. */
export function clipAudioRenderKey(render: ClipAudioRender): string {
  const { stretchRate, pitchSemitones, reversedFromSeconds, timing } = render;
  return `${stretchRate}:${pitchSemitones}:${reversedFromSeconds ?? ""}:${clipTimingKey(timing)}`;
}

const ORIGINAL_AUDIO_KEY = clipAudioRenderKey(ORIGINAL_AUDIO);

export function isOriginalAudio(render: ClipAudioRender): boolean {
  return clipAudioRenderKey(render) === ORIGINAL_AUDIO_KEY;
}

/** Render a decoded file ahead of time, so that playback and export start the same audio. */
export async function renderClipAudio(
  buffer: AudioBuffer,
  render: ClipAudioRender,
): Promise<AudioBuffer> {
  const { stretchRate, pitchSemitones, reversedFromSeconds, timing } = render;
  const timed = timing ? await retimeAudioBuffer(buffer, timing) : buffer;
  const directed =
    reversedFromSeconds === null
      ? timed
      : reverseAudioBuffer(timed, reversedFromSeconds);
  return stretchRate === 1 && pitchSemitones === 0
    ? directed
    : stretchAudioBuffer(directed, stretchRate, pitchSemitones);
}

function reverseAudioBuffer(buffer: AudioBuffer, fromSeconds: number): AudioBuffer {
  const { numberOfChannels, sampleRate } = buffer;
  const length = Math.max(1, Math.round(fromSeconds * sampleRate));
  const reversed = new AudioBuffer({ numberOfChannels, length, sampleRate });
  for (let channel = 0; channel < numberOfChannels; channel += 1) {
    reversed.copyToChannel(
      reverseSamples(buffer.getChannelData(channel), length),
      channel,
    );
  }
  return reversed;
}

/** The first `length` samples backwards, silent where `samples` has already ended. */
export function reverseSamples(
  samples: Float32Array,
  length: number,
): Float32Array<ArrayBuffer> {
  const reversed = new Float32Array(length);
  reversed.set(samples.subarray(0, length));
  return reversed.reverse();
}
