import { afterEach, describe, expect, it, vi } from "vitest";
import { assetUrl } from "./asset-url";
import { WaveformCache, type WaveformCacheStatus } from "./waveform-cache";

function fakeAudioBuffer(opts: {
  length: number;
  sampleRate: number;
  channels: Float32Array[];
}): AudioBuffer {
  return {
    length: opts.length,
    sampleRate: opts.sampleRate,
    numberOfChannels: opts.channels.length,
    duration: opts.length / opts.sampleRate,
    getChannelData: (i: number) => opts.channels[i]!,
  } as AudioBuffer;
}

function flushAsync(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function waitForStatus(
  cache: WaveformCache,
  assetPath: string,
  predicate: (status: WaveformCacheStatus) => boolean,
  attempts = 20,
): Promise<WaveformCacheStatus> {
  for (let i = 0; i < attempts; i += 1) {
    const status = cache.getStatus(assetPath);
    if (predicate(status)) return status;
    await flushAsync();
  }
  return cache.getStatus(assetPath);
}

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

function mockDecode(sampleRate = 48_000, length = 1024) {
  const channel = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    channel[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate);
  }

  return vi.fn(async () =>
    fakeAudioBuffer({
      length,
      sampleRate,
      channels: [channel],
    }),
  );
}

describe("WaveformCache", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("dedupes concurrent request() for the same path", async () => {
    const fetchImpl = mockFetchForPaths({
      "assets/audio/a.wav": { data: new ArrayBuffer(16) },
    });
    const decodeAudioData = mockDecode();
    const cache = new WaveformCache({
      fetchImpl,
      decodeAudioData,
      scheduleIdle: (cb) => cb(),
    });

    expect(cache.request("assets/audio/a.wav").state).toBe("loading");
    expect(cache.request("assets/audio/a.wav").state).toBe("loading");

    const status = await waitForStatus(cache, "assets/audio/a.wav", (s) => s.state === "ready");
    expect(status.state).toBe("ready");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(decodeAudioData).toHaveBeenCalledTimes(1);
  });

  it("loads different paths independently", async () => {
    const fetchImpl = mockFetchForPaths({
      "assets/audio/a.wav": { data: new ArrayBuffer(8) },
      "assets/audio/b.wav": { data: new ArrayBuffer(8) },
    });
    const cache = new WaveformCache({
      fetchImpl,
      decodeAudioData: mockDecode(),
      scheduleIdle: (cb) => cb(),
    });

    cache.request("assets/audio/a.wav");
    cache.request("assets/audio/b.wav");

    const statusA = await waitForStatus(cache, "assets/audio/a.wav", (s) => s.state === "ready");
    const statusB = await waitForStatus(cache, "assets/audio/b.wav", (s) => s.state === "ready");

    expect(statusA.state).toBe("ready");
    expect(statusB.state).toBe("ready");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("evicts the oldest unused entry when exceeding maxEntries", async () => {
    const fetchImpl = mockFetchForPaths({
      "assets/audio/a.wav": { data: new ArrayBuffer(8) },
      "assets/audio/b.wav": { data: new ArrayBuffer(8) },
      "assets/audio/c.wav": { data: new ArrayBuffer(8) },
    });
    const cache = new WaveformCache({
      maxEntries: 2,
      fetchImpl,
      decodeAudioData: mockDecode(),
      scheduleIdle: (cb) => cb(),
    });

    cache.request("assets/audio/a.wav");
    await waitForStatus(cache, "assets/audio/a.wav", (s) => s.state === "ready");

    cache.request("assets/audio/b.wav");
    await waitForStatus(cache, "assets/audio/b.wav", (s) => s.state === "ready");

    expect(cache.size()).toBe(2);
    expect(cache.getStatus("assets/audio/a.wav").state).toBe("ready");

    cache.request("assets/audio/c.wav");
    await waitForStatus(cache, "assets/audio/c.wav", (s) => s.state === "ready");

    expect(cache.size()).toBe(2);
    expect(cache.getStatus("assets/audio/a.wav").state).toBe("idle");
    expect(cache.getStatus("assets/audio/b.wav").state).toBe("ready");
    expect(cache.getStatus("assets/audio/c.wav").state).toBe("ready");
  });

  it("reports fetch failures and allows retry", async () => {
    let shouldFail = true;
    const fetchImpl = vi.fn(async () => {
      if (shouldFail) {
        return { ok: false, status: 500, arrayBuffer: async () => new ArrayBuffer(0) } as Response;
      }
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(8),
      } as Response;
    }) as typeof fetch;

    const cache = new WaveformCache({
      fetchImpl,
      decodeAudioData: mockDecode(),
      scheduleIdle: (cb) => cb(),
    });

    cache.request("assets/audio/fail.wav");
    const errorStatus = await waitForStatus(
      cache,
      "assets/audio/fail.wav",
      (s) => s.state === "error",
    );
    expect(errorStatus).toEqual({
      state: "error",
      error: "Failed to fetch asset: 500",
      canRetry: true,
    });

    shouldFail = false;
    cache.retry("assets/audio/fail.wav");
    const readyStatus = await waitForStatus(
      cache,
      "assets/audio/fail.wav",
      (s) => s.state === "ready",
    );
    expect(readyStatus.state).toBe("ready");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("exposes durationSeconds and peaks on success", async () => {
    const sampleRate = 48_000;
    const length = 2048;
    const cache = new WaveformCache({
      fetchImpl: mockFetchForPaths({ "assets/audio/clip.wav": { data: new ArrayBuffer(16) } }),
      decodeAudioData: mockDecode(sampleRate, length),
      scheduleIdle: (cb) => cb(),
    });

    cache.request("assets/audio/clip.wav");
    const status = await waitForStatus(cache, "assets/audio/clip.wav", (s) => s.state === "ready");

    expect(status.state).toBe("ready");
    if (status.state !== "ready") return;

    expect(status.entry.assetPath).toBe("assets/audio/clip.wav");
    expect(status.entry.durationSeconds).toBeCloseTo(length / sampleRate);
    expect(status.entry.peaks.sampleRate).toBe(sampleRate);
    expect(status.entry.peaks.durationSeconds).toBeCloseTo(length / sampleRate);
    expect(status.entry.peaks.levels.length).toBeGreaterThan(0);
  });

  it("notifies subscribers on state changes", async () => {
    const cache = new WaveformCache({
      fetchImpl: mockFetchForPaths({ "assets/audio/sub.wav": { data: new ArrayBuffer(8) } }),
      decodeAudioData: mockDecode(),
      scheduleIdle: (cb) => cb(),
    });

    const updates: WaveformCacheStatus["state"][] = [];
    cache.subscribe((assetPath, status) => {
      if (assetPath === "assets/audio/sub.wav") updates.push(status.state);
    });

    cache.request("assets/audio/sub.wav");
    await waitForStatus(cache, "assets/audio/sub.wav", (s) => s.state === "ready");

    expect(updates).toContain("loading");
    expect(updates).toContain("ready");
  });

  it("shares the same entry reference for duplicate asset paths", async () => {
    const cache = new WaveformCache({
      fetchImpl: mockFetchForPaths({ "assets/audio/shared.wav": { data: new ArrayBuffer(8) } }),
      decodeAudioData: mockDecode(),
      scheduleIdle: (cb) => cb(),
    });

    cache.request("assets/audio/shared.wav");
    const first = await waitForStatus(cache, "assets/audio/shared.wav", (s) => s.state === "ready");
    const second = cache.request("assets/audio/shared.wav");

    expect(first.state).toBe("ready");
    expect(second.state).toBe("ready");
    if (first.state !== "ready" || second.state !== "ready") return;

    expect(second.entry).toBe(first.entry);
  });

  it("errors immediately for invalid asset paths without fetching", () => {
    const fetchImpl = vi.fn() as typeof fetch;
    const cache = new WaveformCache({ fetchImpl, scheduleIdle: (cb) => cb() });

    const status = cache.request("   ");
    expect(status.state).toBe("error");
    if (status.state === "error") {
      expect(status.canRetry).toBe(true);
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
