import { assetUrl } from "./asset-url";
import { bindWaveformAssetByteCache } from "./waveform-byte-cache-bridge";

const DEFAULT_NAMESPACE = "default";

function normalizeNamespace(namespace?: string): string {
  const trimmed = namespace?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : DEFAULT_NAMESPACE;
}

function cacheId(namespace: string, assetPath: string): string {
  return `${namespace}\0${assetPath}`;
}

/**
 * Reads audio files, once for all who ask for the same one at the same time, such as the waveform
 * and playback when a song opens. The bytes are not kept: a long recording takes tens of
 * megabytes, on top of its decoded audio, and reading it from the disk again is quick.
 */
export class AssetByteCache {
  private readonly fetchImpl: typeof fetch;
  private generation = 0;
  private activeNamespace = DEFAULT_NAMESPACE;
  private readonly inFlight = new Map<string, Promise<ArrayBuffer>>();

  constructor(options?: { fetchImpl?: typeof fetch }) {
    this.fetchImpl = options?.fetchImpl ?? fetch.bind(globalThis);
  }

  getNamespace(): string {
    return this.activeNamespace;
  }

  setNamespace(namespace: string, options?: { clear?: boolean }): void {
    this.activeNamespace = normalizeNamespace(namespace);
    if (options?.clear ?? true) this.clear();
  }

  /** Each caller gets a copy of its own, because decoding takes the bytes away. */
  async fetchBytes(
    namespace: string,
    assetPath: string,
    fetchImpl: typeof fetch = this.fetchImpl,
  ): Promise<ArrayBuffer> {
    const id = cacheId(normalizeNamespace(namespace), assetPath);
    let pending = this.inFlight.get(id);
    if (!pending) {
      pending = this.read(assetPath, fetchImpl).finally(() => {
        if (this.inFlight.get(id) === pending) this.inFlight.delete(id);
      });
      this.inFlight.set(id, pending);
    }
    return (await pending).slice(0);
  }

  /** Reads that are under way fail, so that they can't end up in another song. */
  clear(): void {
    this.generation += 1;
    this.inFlight.clear();
  }

  private async read(assetPath: string, fetchImpl: typeof fetch): Promise<ArrayBuffer> {
    const { generation } = this;
    const failIfInvalidated = () => {
      if (generation !== this.generation) throw new Error("Asset byte cache fetch was invalidated");
    };
    const response = await fetchImpl(assetUrl(assetPath));
    failIfInvalidated();
    if (!response.ok) throw new Error(`Failed to fetch asset: ${response.status}`);
    const bytes = await response.arrayBuffer();
    failIfInvalidated();
    return bytes;
  }
}

export const assetByteCache = new AssetByteCache();
bindWaveformAssetByteCache(assetByteCache);
