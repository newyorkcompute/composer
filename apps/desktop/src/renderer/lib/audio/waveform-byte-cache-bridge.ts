/** Narrow byte-cache surface shared by waveform + playback session hooks. */
export type WaveformAssetByteCache = {
  setNamespace: (namespace: string, options?: { clear?: boolean }) => void;
  clear: (namespace?: string) => void;
  fetchBytes: (
    namespace: string,
    assetPath: string,
    fetchImpl?: typeof fetch,
  ) => Promise<ArrayBuffer>;
};

let sharedByteCache: WaveformAssetByteCache | null = null;

/**
 * Bind the shared asset byte cache after its singleton is constructed.
 * Keeps waveform-cache free of a static import cycle with asset-byte-cache.
 */
export function bindWaveformAssetByteCache(
  byteCache: WaveformAssetByteCache | null,
): void {
  sharedByteCache = byteCache;
}

export function getSharedByteCache(): WaveformAssetByteCache | null {
  return sharedByteCache;
}
