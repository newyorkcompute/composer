import { describe, expect, it, vi } from "vitest";

import { CHAT_MODELS, type ChatProviderId } from "@composer/assistant/chat-models";
import type { CloudClient } from "@composer/cloud/cloud-client";
import { MockLanguageModelV4 } from "ai/test";

import { DictationService } from "./dictation-service";

const KEY = "secret-key";
const wav = new Uint8Array([1, 2, 3]);

function setup(
  respond: () => Response,
  {
    active = "openai",
    keys = ["openai"],
    onServer,
    codexModel,
  }: {
    active?: ChatProviderId;
    keys?: ChatProviderId[];
    onServer?: CloudClient["transcribe"];
    codexModel?: MockLanguageModelV4;
  } = {},
) {
  const fetchImpl = vi.fn(async (_url: unknown, _init?: RequestInit) => respond());
  const onSpend = vi.fn();
  const service = new DictationService({
    onSpend,
    credits: {
      activeClient: async () =>
        onServer ? { transcribe: onServer, streamChat: vi.fn(), lyria: vi.fn() } : null,
    },
    chatProvider: {
      getStatus: async () => ({
        providerId: active,
        modelId: null,
        effort: null,
        configured: true,
        paysWithCredits: false,
        providers: keys.map((id) => ({ id, configured: true, models: CHAT_MODELS[id] })),
      }),
    },
    openAi: {
      resolveConfig: async () => ({
        apiKey: KEY,
        baseURL: "https://api.openai.com/v1",
        model: "gpt",
      }),
    },
    gemini: { resolveApiKey: async () => KEY },
    codex: { chat: { model: () => codexModel } as never },
    fetch: fetchImpl as typeof fetch,
  });
  return { service, fetchImpl, onSpend };
}

const openAiAnswer = (text: string) => Response.json({ text });
const geminiAnswer = (text: string) =>
  Response.json({ steps: [{ type: "model_output", content: [{ type: "text", text }] }] });

describe("DictationService", () => {
  it("asks OpenAI, with names it can take", async () => {
    const { service, fetchImpl } = setup(() => openAiAnswer(" Mute the lead. "));
    const text = await service.transcribe({ wav, names: ["Lead <1>\nold", "snare", " "] });
    expect(text).toBe("Mute the lead.");

    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe("https://api.openai.com/v1/audio/transcriptions");
    const form = init!.body as FormData;
    expect(form.get("model")).toBe("gpt-transcribe");
    const keywords = form.getAll("keywords[]");
    expect(keywords).toContain("Lead 1 old");
    expect(keywords.filter((keyword) => keyword === "snare")).toHaveLength(1);
    expect(keywords).not.toContain("");
  });

  it("asks Gemini when that answers the chat, and leaves out filler words", async () => {
    const { service, fetchImpl } = setup(() => geminiAnswer("Add drums"), {
      active: "gemini",
      keys: ["openai", "gemini"],
    });
    await expect(service.transcribe({ wav, names: ["Keys"] })).resolves.toBe("Add drums");

    const body = JSON.parse(String(fetchImpl.mock.calls[0]![1]!.body));
    expect(body.model).toBe("gemini-transcribe-1");
    expect(body.input[0]).toMatchObject({ type: "audio", data: "AQID" });
    const config = body.generation_config.transcription_config;
    expect(config.mode).toEqual({ type: "smart" });
    expect(config.custom_vocabulary).toContain("Keys");
  });

  it("uses another service when Claude answers the chat", async () => {
    const { service, fetchImpl } = setup(() => geminiAnswer("Hi"), {
      active: "anthropic",
      keys: ["anthropic", "gemini"],
    });
    await service.transcribe({ wav, names: [] });
    expect(String(fetchImpl.mock.calls[0]![0])).toContain("generativelanguage.googleapis.com");
  });

  it.each([
    [" Mute the lead. ", "Mute the lead."],
    ["[no words]", ""],
  ])("lets a model that can hear write it down on the ChatGPT plan", async (answer, text) => {
    const codexModel = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: "text", text: answer }],
        finishReason: { unified: "stop", raw: undefined },
        usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } },
        warnings: [],
      }),
    });
    const { service, fetchImpl, onSpend } = setup(() => openAiAnswer(""), { active: "codex", keys: ["codex"], codexModel });
    await expect(service.transcribe({ wav, names: ["Rhodes pad"] })).resolves.toBe(text);
    expect(JSON.stringify(codexModel.doGenerateCalls[0]!.prompt)).toContain("Rhodes pad");
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(onSpend).not.toHaveBeenCalled();
  });

  it("sends nothing without a key that works for speech", async () => {
    const { service, fetchImpl } = setup(() => openAiAnswer(""), {
      active: "anthropic",
      keys: ["anthropic"],
    });
    await expect(service.transcribe({ wav, names: [] })).rejects.toThrow(/OpenAI or Gemini key/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("asks our server while credits pay, also with a key of one's own", async () => {
    const transcribe = vi.fn<CloudClient["transcribe"]>().mockResolvedValue("Add drums");
    const { service, fetchImpl, onSpend } = setup(() => openAiAnswer(""), { onServer: transcribe });
    await expect(service.transcribe({ wav, names: ["Lead"] })).resolves.toBe("Add drums");
    expect(transcribe).toHaveBeenCalledWith({ wav, names: ["Lead"] }, expect.any(AbortSignal));
    expect(fetchImpl).not.toHaveBeenCalled();
    // Credits have a balance of their own.
    expect(onSpend).not.toHaveBeenCalled();

    transcribe.mockRejectedValue(new Error("You don't have enough credits for this."));
    await expect(service.transcribe({ wav, names: [] })).rejects.toThrow(/^You don't have enough/);
  });

  it("returns no text when no words were heard", async () => {
    const { service, onSpend } = setup(() => openAiAnswer(""));
    await expect(service.transcribe({ wav, names: [] })).resolves.toBe("");
    expect(onSpend).toHaveBeenCalledOnce();
  });

  it("adds what a minute of speech costs to the cost of the chat", async () => {
    const { service, onSpend } = setup(() => openAiAnswer("Add drums"));
    await service.transcribe({ wav: new Uint8Array(16_000 * 2 * 60), names: [] });
    expect(onSpend).toHaveBeenCalledExactlyOnceWith({ kind: "chat", usd: 0.0045 });
  });

  it("pays for one try only, and hides the key when it fails", async () => {
    const { service, fetchImpl, onSpend } = setup(() =>
      Response.json({ error: { message: `Overloaded for ${KEY}` } }, { status: 503 }),
    );
    const failure = await service.transcribe({ wav, names: [] }).catch((error: Error) => error);
    expect(String(failure)).toContain("Overloaded for [REDACTED]");
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(onSpend).not.toHaveBeenCalled();
  });
});
