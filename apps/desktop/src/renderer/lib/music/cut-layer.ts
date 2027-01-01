import { mergeChannelsToMono } from "@composer/listen/mono";
import { encodeWavFromChannels } from "@/lib/audio/encode-wav";
import { matchTracks } from "./track-match";

const FADE_SECONDS = 0.005;
const MATCH_WINDOW_SECONDS = 6;
/** Peak below about -60 dB. */
const SILENT_PEAK = 0.001;
/** 40 dB below the loudest moment, which the rest of the song covers. */
const INAUDIBLE_SHARE = 0.01;

export interface CutLayerInput {
  /** Per-channel samples, all at `sampleRate`. */
  mix: readonly Float32Array[];
  arrangement: readonly Float32Array[];
  layer: readonly Float32Array[];
  sampleRate: number;
  /** Length of the selected bars. The rest of the layer is dropped. */
  length: number;
}

export interface CutLayer {
  wav: Uint8Array;
  /** False when Composer could not tell how late Lyria's version runs. */
  timingConfirmed: boolean;
  /** Silence at the end, where Lyria's version was too short. */
  missingSeconds: number;
  /** How long nothing can be heard at the end, for whatever reason. */
  silentEndSeconds: number;
}

/** Compares the start, middle and end of the mix, to keep long sections fast. */
function matchWindows(length: number, sampleRate: number) {
  const span = Math.min(length, MATCH_WINDOW_SECONDS * sampleRate);
  return [0, 0.5, 1].map((position) => {
    const start = Math.floor((length - span) * position);
    return { start, end: start + span };
  });
}

/**
 * Lyria's version of a mix can start slightly late. The layer has nothing in
 * common with the mix, but it shares its timing with the arrangement, so the
 * offset is measured there.
 */
export function cutLayer(input: CutLayerInput): CutLayer {
  const { sampleRate, length } = input;
  const mix = mergeChannelsToMono(input.mix);
  const match = matchTracks(
    mix,
    mergeChannelsToMono(input.arrangement),
    matchWindows(mix.length, sampleRate),
    sampleRate,
  );
  const timingConfirmed = match?.certain ?? false;
  const lag = timingConfirmed ? match!.lag : 0;
  const fade = Math.round(FADE_SECONDS * sampleRate);

  let peak = 0;
  const channelData = input.layer.map((channel) => {
    const output = new Float32Array(length);
    const start = Math.max(0, -lag);
    const end = Math.min(length, channel.length - lag);
    for (let index = start; index < end; index += 1) {
      const edge = Math.min(
        1,
        (index - start) / fade,
        (end - 1 - index) / fade,
      );
      output[index] = channel[index + lag]! * edge;
      peak = Math.max(peak, Math.abs(output[index]!));
    }
    return output;
  });
  if (peak < SILENT_PEAK) {
    throw new Error("Lyria returned a silent layer.");
  }
  const lastHeard = Math.max(
    ...channelData.map((channel) =>
      channel.findLastIndex((sample) => Math.abs(sample) >= peak * INAUDIBLE_SHARE),
    ),
  );
  return {
    wav: encodeWavFromChannels({
      sampleRate,
      numberOfChannels: channelData.length,
      channelData,
    }),
    timingConfirmed,
    missingSeconds:
      Math.max(0, length - ((input.layer[0]?.length ?? 0) - lag)) / sampleRate,
    silentEndSeconds: (length - 1 - lastHeard) / sampleRate,
  };
}
