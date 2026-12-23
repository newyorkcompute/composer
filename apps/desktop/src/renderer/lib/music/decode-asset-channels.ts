import { assetByteCache } from "@/lib/audio/asset-byte-cache";

/** Uploads and splices use the rate Lyria returns. */
export const LYRIA_SAMPLE_RATE = 48_000;

export async function decodeChannels(
  bytes: ArrayBuffer,
  sampleRate = LYRIA_SAMPLE_RATE,
): Promise<Float32Array[]> {
  const context = new OfflineAudioContext(1, 1, sampleRate);
  const buffer = await context.decodeAudioData(bytes);
  return Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
    buffer.getChannelData(channel),
  );
}

export async function decodeAssetChannels(
  assetPath: string,
): Promise<Float32Array[]> {
  return decodeChannels(
    await assetByteCache.fetchBytes(assetByteCache.getNamespace(), assetPath),
  );
}
