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

  it("returns copy-on-read buffers that do not mutate stored bytes", async () => {
    const source = new Uint8Array([1, 2, 3, 4]);
    const fetchImpl = mockFetchForPaths({
      "assets/audio/a.wav": { data: source.buffer },
    });
    const cache = new AssetByteCache({ fetchImpl });

    const first = new Uint8Array(
      await cache.fetchBytes("session-1", "assets/audio/a.wav"),
    );
    const second = new Uint8Array(
      await cache.fetchBytes("session-1", "assets/audio/a.wav"),
    );

    first[0] = 99;
    expect(second[0]).toBe(1);
    expect(cache.has("session-1", "assets/audio/a.wav")).toBe(true);
  });

  it("isolates the same asset path across namespaces", async () => {
    const fetchImpl = mockFetchForPaths({
      "assets/audio/shared.wav": { data: new ArrayBuffer(8) },
    });
    const cache = new AssetByteCache({ fetchImpl });

    await cache.fetchBytes("project-a", "assets/audio/shared.wav");
    await cache.fetchBytes("project-b", "assets/audio/shared.wav");

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(cache.size("project-a")).toBe(1);
    expect(cache.size("project-b")).toBe(1);
  });

  it("clear(namespace) removes only that namespace and revokes blob URLs", async () => {
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => "blob:mock-a"),
      revokeObjectURL,
    });

    const fetchImpl = mockFetchForPaths({
      "assets/audio/a.wav": { data: new ArrayBuffer(8) },
      "assets/audio/b.wav": { data: new ArrayBuffer(8) },
    });
    const cache = new AssetByteCache({ fetchImpl });

    await cache.getBlobUrl("project-a", "assets/audio/a.wav");
    await cache.getBlobUrl("project-b", "assets/audio/b.wav");
    expect(cache.size()).toBe(2);

    cache.clear("project-a");

    expect(cache.size("project-a")).toBe(0);
    expect(cache.size("project-b")).toBe(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-a");
  });

  it("setNamespace with clear resets entries for a new session", async () => {
    const fetchImpl = mockFetchForPaths({
      "assets/audio/a.wav": { data: new ArrayBuffer(8) },
    });
    const cache = new AssetByteCache({ fetchImpl });

    cache.setNamespace("session-1");
    await cache.fetchBytes("session-1", "assets/audio/a.wav");
    expect(cache.size()).toBe(1);

    cache.setNamespace("session-2");
    expect(cache.getNamespace()).toBe("session-2");
    expect(cache.size()).toBe(0);

    await cache.fetchBytes("session-2", "assets/audio/a.wav");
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
    expect(cache.has("session-1", "assets/audio/stale.wav")).toBe(false);
  });
});
