import { afterEach, describe, expect, it, vi } from "vitest";
import { assetUrl } from "./asset-url";
import { AssetByteCache } from "./asset-byte-cache";

function mockFetchForPaths(
  paths: Record<string, { ok?: boolean; status?: number; data?: ArrayBuffer }>,
): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const entry = Object.entries(paths).find(([path]) => url === assetUrl(path));
    if (!entry) {
      return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) } as Response;
    }

    const [, config] = entry;
    return {
      ok: config.ok ?? true,
      status: config.status ?? 200,
      arrayBuffer: async () => config.data ?? new ArrayBuffer(8),
    } as Response;
  }) as typeof fetch;
}

function flushAsync(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe("AssetByteCache", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("dedupes concurrent fetchBytes for the same namespace and path", async () => {
    const fetchImpl = mockFetchForPaths({
      "assets/audio/a.wav": { data: new ArrayBuffer(16) },
    });
    const cache = new AssetByteCache({ fetchImpl });

    const first = cache.fetchBytes("session-1", "assets/audio/a.wav");
    const second = cache.fetchBytes("session-1", "assets/audio/a.wav");

    const [a, b] = await Promise.all([first, second]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(a.byteLength).toBe(16);
    expect(b.byteLength).toBe(16);
    expect(a).not.toBe(b);
  });

  it("gives each caller bytes of its own", async () => {
    const fetchImpl = mockFetchForPaths({
      "assets/audio/a.wav": { data: new Uint8Array([1, 2, 3, 4]).buffer },
    });
    const cache = new AssetByteCache({ fetchImpl });

    const [first, second] = await Promise.all(
      [1, 2].map(() => cache.fetchBytes("session-1", "assets/audio/a.wav")),
    );

    new Uint8Array(first!)[0] = 99;
    expect(new Uint8Array(second!)[0]).toBe(1);
  });

  it("reads a file again later instead of keeping it", async () => {
    const fetchImpl = mockFetchForPaths({ "assets/audio/a.wav": {} });
    const cache = new AssetByteCache({ fetchImpl });

    await cache.fetchBytes("session-1", "assets/audio/a.wav");
    await cache.fetchBytes("session-1", "assets/audio/a.wav");

    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("isolates the same asset path across namespaces", async () => {
    const fetchImpl = mockFetchForPaths({ "assets/audio/shared.wav": {} });
    const cache = new AssetByteCache({ fetchImpl });

    await Promise.all(
      ["project-a", "project-b"].map((name) => cache.fetchBytes(name, "assets/audio/shared.wav")),
    );

    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("invalidates in-flight loads after clear", async () => {
    let resolveFetch: (() => void) | undefined;
    const fetchGate = new Promise<void>((resolve) => {
      resolveFetch = resolve;
    });

    const fetchImpl = vi.fn(async () => {
      await fetchGate;
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(8),
      } as Response;
    }) as typeof fetch;

    const cache = new AssetByteCache({ fetchImpl });
    const pending = cache.fetchBytes("session-1", "assets/audio/stale.wav");
    const expectation = expect(pending).rejects.toThrow(/invalidated/i);

    await flushAsync();
    cache.clear();
    resolveFetch?.();
    await expectation;
  });
});
