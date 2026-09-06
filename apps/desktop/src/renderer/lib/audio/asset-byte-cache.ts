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
 * Session-scoped cache of raw asset bytes keyed by namespace + assetPath.
 * Deduplicates network fetches between waveform decode and Tone playback.
 */
export class AssetByteCache {
  private readonly fetchImpl: typeof fetch;
  private generation = 0;
  private activeNamespace = DEFAULT_NAMESPACE;
  private readonly entries = new Map<string, ArrayBuffer>();
  private readonly blobUrls = new Map<string, string>();
  private readonly inFlight = new Map<string, Promise<ArrayBuffer>>();

  constructor(options?: { fetchImpl?: typeof fetch }) {
    this.fetchImpl = options?.fetchImpl ?? fetch.bind(globalThis);
  }

  getNamespace(): string {
    return this.activeNamespace;
  }

  setNamespace(namespace: string, options?: { clear?: boolean }): void {
    const nextNamespace = normalizeNamespace(namespace);
    const shouldClear = options?.clear ?? true;
    this.activeNamespace = nextNamespace;
    if (shouldClear) {
      this.clear();
    }
  }

  getGeneration(): number {
    return this.generation;
  }

  has(namespace: string, assetPath: string): boolean {
    return this.entries.has(cacheId(normalizeNamespace(namespace), assetPath));
  }

  /**
   * Fetch asset bytes once per cache key. Returns a detached copy (copy-on-read).
   * When `revalidate` is true, bypasses cached bytes and refreshes the entry.
   */
  async fetchBytes(
    namespace: string,
    assetPath: string,
    fetchImpl: typeof fetch = this.fetchImpl,
    options?: { revalidate?: boolean },
  ): Promise<ArrayBuffer> {
    const normalized = normalizeNamespace(namespace);
    const id = cacheId(normalized, assetPath);

    if (!options?.revalidate) {
      const cached = this.entries.get(id);
      if (cached) {
        return cached.slice(0);
      }
    } else {
      this.revokeBlobUrl(id);
      this.entries.delete(id);
    }

    let pending = this.inFlight.get(id);
    if (!pending) {
      const loadGeneration = this.generation;
      pending = this.loadFromNetwork(id, assetPath, loadGeneration, fetchImpl).finally(() => {
        if (this.inFlight.get(id) === pending) {
          this.inFlight.delete(id);
        }
      });
      this.inFlight.set(id, pending);
    }

    const stored = await pending;
    if (!this.entries.has(id)) {
      throw new Error("Asset byte cache entry was invalidated during fetch");
    }
    return stored.slice(0);
  }

  /**
   * Blob URL for Tone.Player.load without a second network fetch.
   * Revoked when the cache entry is cleared or evicted.
   */
  async getBlobUrl(
    namespace: string,
    assetPath: string,
    fetchImpl: typeof fetch = this.fetchImpl,
  ): Promise<string> {
    const normalized = normalizeNamespace(namespace);
    const id = cacheId(normalized, assetPath);

    const existingUrl = this.blobUrls.get(id);
    if (existingUrl) return existingUrl;

    await this.fetchBytes(normalized, assetPath, fetchImpl);

    const stored = this.entries.get(id);
    if (!stored) {
      throw new Error("Asset byte cache entry missing after fetch");
    }

    const staleUrl = this.blobUrls.get(id);
    if (staleUrl) {
      URL.revokeObjectURL(staleUrl);
      this.blobUrls.delete(id);
    }
    // react-doctor-disable-next-line react-doctor/no-create-object-url-without-revoke -- cached URLs are revoked in revokeBlobUrl/clear
    const url = URL.createObjectURL(new Blob([stored]));
    this.blobUrls.set(id, url);
    return url;
  }

  clear(namespace?: string): void {
    this.generation += 1;
    for (const pending of this.inFlight.values()) {
      void pending.catch(() => undefined);
    }
    this.inFlight.clear();

    if (namespace === undefined) {
      this.revokeAllBlobUrls();
      this.entries.clear();
      return;
    }

    const normalized = normalizeNamespace(namespace);
    const prefix = `${normalized}\0`;

    for (const id of [...this.entries.keys()]) {
      if (!id.startsWith(prefix)) continue;
      this.revokeBlobUrl(id);
      this.entries.delete(id);
    }
  }

  size(namespace?: string): number {
    if (namespace === undefined) {
      return this.entries.size;
    }
    const prefix = `${normalizeNamespace(namespace)}\0`;
    let count = 0;
    for (const id of this.entries.keys()) {
      if (id.startsWith(prefix)) count += 1;
    }
    return count;
  }

  private async loadFromNetwork(
    id: string,
    assetPath: string,
    loadGeneration: number,
    fetchImpl: typeof fetch,
  ): Promise<ArrayBuffer> {
    const response = await fetchImpl(assetUrl(assetPath));
    if (loadGeneration !== this.generation) {
      throw new Error("Asset byte cache fetch was invalidated");
    }
    if (!response.ok) {
      throw new Error(`Failed to fetch asset: ${response.status}`);
    }

    const buffer = await response.arrayBuffer();
    if (loadGeneration !== this.generation) {
      throw new Error("Asset byte cache fetch was invalidated");
    }

    const owned = buffer.slice(0);
    this.revokeBlobUrl(id);
    this.entries.set(id, owned);
    return owned;
  }

  private revokeBlobUrl(id: string): void {
    const url = this.blobUrls.get(id);
    if (!url) return;
    URL.revokeObjectURL(url);
    this.blobUrls.delete(id);
  }

  private revokeAllBlobUrls(): void {
    for (const id of [...this.blobUrls.keys()]) {
      this.revokeBlobUrl(id);
    }
  }
}

export const assetByteCache = new AssetByteCache();
bindWaveformAssetByteCache(assetByteCache);
