import { describe, expect, it, vi } from "vitest";

import { isMusicCancelledError } from "@composer/ai-music/errors";
import type { MusicListenRequest } from "@composer/desktop/shared/music-listen-schema";
import { MockLanguageModelV4 } from "ai/test";

import { AudioListeningService } from "./audio-listening-service";

const KEY = "gem-secret";
const HEARD = {
  summary: "A soft piano loop.",
  instruments: ["piano"],
  key: "C major",
  drumPattern: "none",
  bars: [{ bar: 1, chords: ["C"] }],
  suggestion: "Drums, for movement.",
};
const request: MusicListenRequest = {
  requestId: "00000000-0000-4000-8000-000000000001",
  wav: new Uint8Array([1, 2, 3]),
  tempoBpm: 92.504,
  timeSignature: "3/4",
  bars: 4,
};

function setup(respond: (init: RequestInit) => Promise<Response>) {
  const fetchImpl = vi.fn((_url: unknown, init?: RequestInit) => respond(init!));
  const onSpend = vi.fn();
  const service = new AudioListeningService(
    { getStatus: async () => ({ configured: true }) as never, resolveApiKey: async () => KEY },
    { getStatus: async () => ({ configured: true }), chat: {} as never },
    onSpend,
    fetchImpl as typeof fetch,
  );
  return { service, fetchImpl, onSpend };
}

const answer = async (text: string) =>
  Response.json({
    candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: "STOP" }],
    usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 },
  });

describe("AudioListeningService", () => {
  it("sends the audio with its tempo and bars, and returns what was heard", async () => {
    const { service, fetchImpl, onSpend } = setup(() => answer(JSON.stringify(HEARD)));
    await expect(
      service.listen(request, new AbortController().signal),
    ).resolves.toEqual(HEARD);

    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toContain("gemini-4-neon");
    const [text, audio] = JSON.parse(String(init!.body)).contents[0].parts;
    expect(text.text).toContain("4 bars of 3/4 at 92.5 BPM");
    expect(audio.inlineData).toEqual({ mimeType: "audio/wav", data: "AQID" });
    expect(onSpend).toHaveBeenCalledExactlyOnceWith({
      kind: "chat",
      usd: expect.closeTo(18 / 1_000_000, 8),
    });
  });

  it.each([
    ["without a Gemini key", async () => ({ configured: false }) as never],
    ["whose Gemini key can't be read", () => Promise.reject(new Error("can't decrypt"))],
  ])("lets Codex listen for someone %s, which costs nothing extra", async (_, getStatus) => {
    const model = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: "text", text: JSON.stringify(HEARD) }],
        finishReason: { unified: "stop", raw: undefined },
        usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } },
        warnings: [],
      }),
    });
    const onSpend = vi.fn();
    const pickModel = vi.fn(() => model);
    const service = new AudioListeningService(
      { getStatus, resolveApiKey: () => Promise.reject(new Error("no key")) },
      { getStatus: async () => ({ configured: true }), chat: { model: pickModel } as never },
      onSpend,
    );
    await expect(service.listen(request, new AbortController().signal)).resolves.toEqual(HEARD);
    expect(pickModel).toHaveBeenCalledExactlyOnceWith("gpt-6.3-astra");
    expect(model.doGenerateCalls[0]!.prompt.at(-1)!.content[1]).toMatchObject({ type: "file", mediaType: "audio/wav" });
    expect(onSpend).not.toHaveBeenCalled();
  });

  it("makes one request, and hides the key when it fails", async () => {
    const { service, fetchImpl, onSpend } = setup(async () =>
      Response.json(
        { error: { code: 503, message: `Overloaded for ${KEY}`, status: "UNAVAILABLE" } },
        { status: 503 },
      ),
    );
    const failure = service.listen(request, new AbortController().signal);
    await expect(failure).rejects.toThrow("Overloaded for [REDACTED]");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(onSpend).not.toHaveBeenCalled();
  });

  it("stops when the user stops it", async () => {
    const controller = new AbortController();
    const { service } = setup(
      ({ signal }) =>
        new Promise((_, reject) => {
          signal!.addEventListener("abort", () => reject(signal!.reason));
          controller.abort();
        }),
    );
    const error = await service.listen(request, controller.signal).catch((e) => e);
    expect(isMusicCancelledError(error)).toBe(true);
  });
});
