import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./waveform-peaks-worker-client", async () => {
  const { generateWaveformPeaksAsync } = await import("./waveform-peaks");
  return {
    generateWaveformPeaksWithWorker: generateWaveformPeaksAsync,
    isWaveformPeaksWorkerAvailable: () => false,
    resetWaveformPeaksWorkerClientForTests: () => {},
  };
});

import { assetUrl } from "./asset-url";
import { generateWaveformPeaksAsync } from "./waveform-peaks";
import { clearWaveformCache, WaveformCache, type WaveformCacheStatus } from "./waveform-cache";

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
  attempts = 40,
  options?: { namespace?: string },
): Promise<WaveformCacheStatus> {
  for (let i = 0; i < attempts; i += 1) {
    const status = cache.getStatus(assetPath, options);
    if (predicate(status)) return status;
    await flushAsync();
  }
  return cache.getStatus(assetPath, options);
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

function mainThreadPeakGenerator() {
  return generateWaveformPeaksAsync;
}

describe("WaveformCache", () => {
  afterEach(() => {
    clearWaveformCache();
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
      generateWaveformPeaks: mainThreadPeakGenerator(),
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
      generateWaveformPeaks: mainThreadPeakGenerator(),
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
      generateWaveformPeaks: mainThreadPeakGenerator(),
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

  it("keeps every waveform that is on screen, however many there are", async () => {
    const paths = ["a", "b", "c", "d"].map((name) => `assets/audio/${name}.wav`);
    const decodeAudioData = mockDecode();
    const cache = new WaveformCache({
      maxEntries: 1,
      fetchImpl: mockFetchForPaths(
        Object.fromEntries(paths.map((path) => [path, { data: new ArrayBuffer(8) }])),
      ),
      decodeAudioData,
      scheduleIdle: (cb) => cb(),
      generateWaveformPeaks: mainThreadPeakGenerator(),
    });
    const states: WaveformCacheStatus["state"][] = [];
    const shown = paths.slice(0, 3);
    const [hideFirst] = shown.map((path) =>
      cache.subscribe(path, ({ state }) => states.push(state)),
    );
    const load = async (path: string) => {
      cache.request(path);
      await waitForStatus(cache, path, (s) => s.state === "ready");
    };

    for (const path of shown) await load(path);
    expect(states).not.toContain("idle");
    expect(decodeAudioData).toHaveBeenCalledTimes(3);

    hideFirst!();
    await load(paths[3]!);
    expect(paths.map((path) => cache.getStatus(path).state)).toEqual([
      "idle",
      "ready",
      "ready",
      "ready",
    ]);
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
      generateWaveformPeaks: mainThreadPeakGenerator(),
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
      generateWaveformPeaks: mainThreadPeakGenerator(),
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
      generateWaveformPeaks: mainThreadPeakGenerator(),
    });

    const updates: WaveformCacheStatus["state"][] = [];
    cache.subscribe("assets/audio/sub.wav", (status) => updates.push(status.state));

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
      generateWaveformPeaks: mainThreadPeakGenerator(),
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

  it("isolates the same asset path across namespaces", async () => {
    const fetchImpl = mockFetchForPaths({
      "assets/audio/shared.wav": { data: new ArrayBuffer(8) },
    });
    const decodeA = mockDecode(48_000, 1024);
    const decodeB = mockDecode(44_100, 2048);
    let decodeCall = 0;
    const decodeAudioData = vi.fn(async () => {
      decodeCall += 1;
      return decodeCall === 1 ? await decodeA() : await decodeB();
    });

    const cache = new WaveformCache({
      fetchImpl,
      decodeAudioData,
      scheduleIdle: (cb) => cb(),
      generateWaveformPeaks: mainThreadPeakGenerator(),
    });

    cache.request("assets/audio/shared.wav", { namespace: "project-a" });
    await waitForStatus(cache, "assets/audio/shared.wav", (s) => s.state === "ready", 40, {
      namespace: "project-a",
    });

    cache.request("assets/audio/shared.wav", { namespace: "project-b" });
    const statusB = await waitForStatus(
      cache,
      "assets/audio/shared.wav",
      (s) => s.state === "ready",
      40,
      { namespace: "project-b" },
    );

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(statusB.state).toBe("ready");
    if (statusB.state !== "ready") return;
    expect(statusB.entry.namespace).toBe("project-b");
  });

  it("clear() bumps generation so stale in-flight loads cannot repopulate", async () => {
    let resolveDecode: (() => void) | undefined;
    const decodeGate = new Promise<void>((resolve) => {
      resolveDecode = resolve;
    });

    const fetchImpl = mockFetchForPaths({
      "assets/audio/stale.wav": { data: new ArrayBuffer(8) },
    });
    const decodeAudioData = vi.fn(async () => {
      await decodeGate;
      return fakeAudioBuffer({
        length: 1024,
        sampleRate: 48_000,
        channels: [new Float32Array(1024)],
      });
    });

    const cache = new WaveformCache({
      fetchImpl,
      decodeAudioData,
      scheduleIdle: (cb) => cb(),
      generateWaveformPeaks: mainThreadPeakGenerator(),
    });

    cache.request("assets/audio/stale.wav");
    await flushAsync();
    await flushAsync();

    const generationBefore = cache.getGeneration();
    cache.clear();
    expect(cache.getGeneration()).toBe(generationBefore + 1);

    resolveDecode?.();
    await flushAsync();
    await flushAsync();

    expect(cache.getStatus("assets/audio/stale.wav").state).toBe("idle");
    expect(decodeAudioData).toHaveBeenCalledTimes(1);
  });

  it("setNamespace() clears cache and switches active namespace", async () => {
    const cache = new WaveformCache({
      fetchImpl: mockFetchForPaths({ "assets/audio/ns.wav": { data: new ArrayBuffer(8) } }),
      decodeAudioData: mockDecode(),
      scheduleIdle: (cb) => cb(),
      generateWaveformPeaks: mainThreadPeakGenerator(),
    });

    cache.setNamespace("project-a");
    cache.request("assets/audio/ns.wav");
    await waitForStatus(cache, "assets/audio/ns.wav", (s) => s.state === "ready");
    expect(cache.getNamespace()).toBe("project-a");
    expect(cache.size()).toBe(1);

    cache.setNamespace("project-b");
    expect(cache.getNamespace()).toBe("project-b");
    expect(cache.size()).toBe(0);
    expect(cache.getStatus("assets/audio/ns.wav").state).toBe("idle");
  });

  it("clear(namespace) only removes entries for that namespace", async () => {
    const cache = new WaveformCache({
      fetchImpl: mockFetchForPaths({
        "assets/audio/a.wav": { data: new ArrayBuffer(8) },
        "assets/audio/b.wav": { data: new ArrayBuffer(8) },
      }),
      decodeAudioData: mockDecode(),
      scheduleIdle: (cb) => cb(),
      generateWaveformPeaks: mainThreadPeakGenerator(),
    });

    cache.request("assets/audio/a.wav", { namespace: "project-a" });
    cache.request("assets/audio/b.wav", { namespace: "project-b" });
    await waitForStatus(cache, "assets/audio/a.wav", (s) => s.state === "ready", 40, {
      namespace: "project-a",
    });
    await waitForStatus(cache, "assets/audio/b.wav", (s) => s.state === "ready", 40, {
      namespace: "project-b",
    });

    cache.clear("project-a");

    expect(cache.getStatus("assets/audio/a.wav", { namespace: "project-a" }).state).toBe("idle");
    expect(cache.getStatus("assets/audio/b.wav", { namespace: "project-b" }).state).toBe("ready");
    expect(cache.size("project-a")).toBe(0);
    expect(cache.size("project-b")).toBe(1);
  });

  it("clear() notifies subscribers for removed entries", async () => {
    const cache = new WaveformCache({
      fetchImpl: mockFetchForPaths({ "assets/audio/clear-me.wav": { data: new ArrayBuffer(8) } }),
      decodeAudioData: mockDecode(),
      scheduleIdle: (cb) => cb(),
      generateWaveformPeaks: mainThreadPeakGenerator(),
    });

    const cleared: WaveformCacheStatus["state"][] = [];
    cache.subscribe("assets/audio/clear-me.wav", (status) => cleared.push(status.state));

    cache.request("assets/audio/clear-me.wav");
    await waitForStatus(cache, "assets/audio/clear-me.wav", (s) => s.state === "ready");

    cache.clear();
    expect(cleared).toContain("idle");
    expect(cache.getStatus("assets/audio/clear-me.wav").state).toBe("idle");
  });
});
