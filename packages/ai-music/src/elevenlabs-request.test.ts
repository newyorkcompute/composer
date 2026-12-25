import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchMusicWithRetries, readResponseJsonWithAbort } from "./elevenlabs-request";
import { MusicCancelledError } from "./errors";

const fetchMusic = vi.fn();
const sleep = vi.fn(async (_ms: number) => {});
let clock = 0;

const failure = (status: number, headers?: Record<string, string>, body: unknown = {}) =>
  Response.json(body, { status, headers });

const request = (mode: "compose" | "plan", signal?: AbortSignal, overrides = {}) =>
  fetchMusicWithRetries(
    "https://api.elevenlabs.io/v1/music",
    { method: "POST" },
    {
      mode,
      externalSignal: signal,
      deadlineMs: 100_000,
      fetchMusic,
      retryDelayDeps: { random: () => 1 },
      sleep,
      now: () => clock,
      ...overrides,
    },
  );

beforeEach(() => {
  fetchMusic.mockReset();
  sleep.mockClear();
  clock = 0;
});

describe("requests to ElevenLabs", () => {
  it("waits as long as it is told to after a rate limit", async () => {
    fetchMusic
      .mockResolvedValueOnce(failure(429, { "retry-after": "2" }))
      .mockResolvedValueOnce(Response.json({ ok: true }));

    const { response, abort } = await request("compose");
    expect(await readResponseJsonWithAbort(response, abort.signal)).toEqual({ ok: true });
    abort.dispose();
    expect(sleep).toHaveBeenCalledExactlyOnceWith(2_000, undefined);
  });

  it.each([
    ["503", () => fetchMusic.mockResolvedValueOnce(failure(503))],
    ["a lost connection", () => fetchMusic.mockRejectedValueOnce(new TypeError("fetch failed"))],
  ])("repeats a free request after %s, but never a paid one", async (_, fail) => {
    fail();
    await expect(request("compose")).rejects.toThrow("ElevenLabs music generation failed.");
    expect(fetchMusic).toHaveBeenCalledOnce();

    fetchMusic.mockReset();
    fail();
    fetchMusic.mockResolvedValueOnce(Response.json({}));
    const { abort } = await request("plan");
    abort.dispose();
    expect(fetchMusic).toHaveBeenCalledTimes(2);
  });

  it("does not wait for a rate limit that lasts longer than it may wait", async () => {
    fetchMusic.mockResolvedValueOnce(failure(429, { "retry-after": "90" }));
    await expect(request("compose")).rejects.toThrow("Try again in 90 seconds.");
    expect(sleep).not.toHaveBeenCalled();
    expect(fetchMusic).toHaveBeenCalledOnce();
  });

  it("gives up after four rate limits, and says when to try again", async () => {
    fetchMusic.mockImplementation(async () =>
      failure(429, { "retry-after": "1", "request-id": "request-1" }),
    );
    await expect(request("compose")).rejects.toMatchObject({
      message: "ElevenLabs rate limit exceeded. Try again in 1 second. (Request ID: request-1)",
      retryAfterMs: 1_000,
    });
    expect(fetchMusic).toHaveBeenCalledTimes(4);
  });

  it("passes on what ElevenLabs suggests instead", async () => {
    fetchMusic.mockResolvedValueOnce(
      failure(422, {}, { detail: { prompt_suggestion: "Describe the mood." } }),
    );
    await expect(request("compose")).rejects.toMatchObject({
      message: "ElevenLabs rejected the music generation request. Describe the mood.",
      promptSuggestion: "Describe the mood.",
    });
  });

  it("never shows the API key", async () => {
    fetchMusic.mockRejectedValueOnce(new Error("bad header: secret"));
    await expect(request("compose")).rejects.toThrow(/^ElevenLabs music generation failed\.$/);
  });

  it("stops at its deadline and when it is cancelled", async () => {
    clock = 100_000;
    await expect(request("compose")).rejects.toThrow("timed out");
    await expect(request("compose", AbortSignal.abort())).rejects.toBeInstanceOf(
      MusicCancelledError,
    );
    expect(fetchMusic).not.toHaveBeenCalled();
  });

  it("stops waiting for an answer that stalls", async () => {
    const stalled = () => new Response(new ReadableStream({}));
    const timeout = new AbortController();
    const timedOut = readResponseJsonWithAbort(stalled(), timeout.signal);
    timeout.abort();
    await expect(timedOut).rejects.toThrow("timed out");

    const user = new AbortController();
    const cancelled = readResponseJsonWithAbort(
      stalled(),
      new AbortController().signal,
      user.signal,
    );
    user.abort();
    await expect(cancelled).rejects.toBeInstanceOf(MusicCancelledError);
  });

  it("can be cancelled while it waits to try again", async () => {
    const user = new AbortController();
    fetchMusic.mockResolvedValue(failure(429, { "retry-after": "20" }));
    const waiting = request("compose", user.signal, { sleep: undefined });
    await vi.waitFor(() => expect(fetchMusic).toHaveBeenCalledOnce());
    setTimeout(() => user.abort(), 5);
    await expect(waiting).rejects.toBeInstanceOf(MusicCancelledError);
    expect(fetchMusic).toHaveBeenCalledOnce();
  });

  it("tries again by itself once the wait is over", async () => {
    fetchMusic
      .mockResolvedValueOnce(failure(429, { "retry-after": "0.01" }))
      .mockResolvedValueOnce(Response.json({}));
    const { abort } = await request("compose", new AbortController().signal, { sleep: undefined });
    abort.dispose();
    expect(fetchMusic).toHaveBeenCalledTimes(2);
  });

  it("stops a request that gets no answer before the deadline", async () => {
    fetchMusic.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal!.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          );
        }),
    );
    await expect(request("compose", undefined, { deadlineMs: 5 })).rejects.toThrow("timed out");
  });

  it("explains an error page that is not JSON by its status", async () => {
    fetchMusic.mockResolvedValueOnce(new Response("<html>", { status: 401 }));
    await expect(request("compose")).rejects.toThrow("API key is invalid");
  });
});
