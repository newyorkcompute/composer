import { assetByteCache } from "./asset-byte-cache";
import { mergeChannelsToMono } from "@composer/listen/mono";

const DEFAULT_SAMPLE_RATE = 44_100;

/** Decode a project file for analysis, at `sampleRate`. */
export async function decodeMono(
  assetPath: string,
  sampleRate = DEFAULT_SAMPLE_RATE,
) {
  const bytes = await assetByteCache.fetchBytes(
    assetByteCache.getNamespace(),
    assetPath,
  );
  const context = new OfflineAudioContext(1, 1, sampleRate);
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
