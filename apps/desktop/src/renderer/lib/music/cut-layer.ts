import { mergeChannelsToMono } from "@composer/listen/mono";
import { integratedLoudness } from "@composer/listen/loudness";
import { encodeWavFromChannels } from "@/lib/audio/encode-wav";
import { matchTracks } from "./track-match";

const FADE_SECONDS = 0.005;
const MATCH_WINDOW_SECONDS = 6;
/** How much the length of a part may differ from the mix that it was written over. */
const SAME_LENGTH_SECONDS = 0.1;
/** The quietest level that loudness can be measured at, in LUFS. */
const LOUDNESS_FLOOR = -70;
/** Peak below about -60 dB. */
const SILENT_PEAK = 0.001;
/** 40 dB below the loudest moment, which the rest of the song covers. */
const INAUDIBLE_SHARE = 0.01;

export interface CutLayerInput {
  /** Per-channel samples, all at `sampleRate`. */
  mix: readonly Float32Array[];
  /** Lyria's version of the mix with the layer in it. Without one, the layer starts with the mix. */
  arrangement?: readonly Float32Array[];
  layer: readonly Float32Array[];
  sampleRate: number;
  /** Length of the selected bars. The rest of the layer is dropped. */
  length: number;
}

export interface CutLayer {
  wav: Uint8Array;
  /** False when Composer could not tell how late the layer runs. */
  timingConfirmed: boolean;
  /** Silence at the end, where the layer was too short. */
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
 * offset is measured there. Mureka returns no arrangement, and its layer is in
 * time when it is as long as the mix.
 */
function layerTiming({ mix, arrangement, layer, sampleRate }: CutLayerInput) {
  if (!arrangement) {
    const difference = Math.abs((layer[0]?.length ?? 0) - mix[0]!.length);
    return { timingConfirmed: difference <= SAME_LENGTH_SECONDS * sampleRate, lag: 0 };
  }
  const mono = mergeChannelsToMono(mix);
  const match = matchTracks(
    mono,
    mergeChannelsToMono(arrangement),
    matchWindows(mono.length, sampleRate),
    sampleRate,
  );
  return match?.certain ? { timingConfirmed: true, lag: match.lag } : { timingConfirmed: false, lag: 0 };
}

/** Mureka masters a part as loud as a whole song, so it is turned down to the mix. Lyria's fits already. */
function layerGain({ mix, arrangement, layer }: CutLayerInput): number {
  if (arrangement) return 1;
  const loudness = integratedLoudness(layer);
  const target = integratedLoudness(mix) ?? LOUDNESS_FLOOR;
  return loudness === null ? 1 : Math.min(1, 10 ** ((target - loudness) / 20));
}

export function cutLayer(input: CutLayerInput): CutLayer {
  const { sampleRate, length } = input;
  const { timingConfirmed, lag } = layerTiming(input);
  const gain = layerGain(input);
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
      output[index] = channel[index + lag]! * edge * gain;
      peak = Math.max(peak, Math.abs(channel[index + lag]! * edge));
    }
    return output;
  });
  if (peak < SILENT_PEAK) {
    throw new Error("The new layer is silent.");
  }
  const lastHeard = Math.max(
    ...channelData.map((channel) =>
      channel.findLastIndex((sample) => Math.abs(sample) >= peak * gain * INAUDIBLE_SHARE),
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
