import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildCompactProjectContext } from "@/lib/agent/context";
import { DEMO_PROJECT } from "@/lib/project/demo";
import type {
  AgentChunkEnvelope,
  AgentStreamRequest,
} from "@composer/desktop/shared/agent-chat";
import type { ChatProviderId } from "@composer/desktop/shared/chat-provider";
import { AgentService } from "./agent-service";
import { ChatProviderService } from "./chat-provider-service";

const GEMINI_KEY = "gem-secret";

type Key = boolean | "unreadable";

function createService(keys: { openAi: Key; gemini: Key }, chosen?: ChatProviderId) {
  const status = (key: Key) => ({
    configured: key === true,
    source: key ? ("stored" as const) : ("none" as const),
    secureStorageAvailable: true,
  });
  return new ChatProviderService({
    openAi: {
      getStatus: async () => ({
        ...status(keys.openAi),
        baseURL: "https://api.openai.com/v1",
        model: "gpt-5.4-mini",
        customBaseUrl: false,
      }),
      resolveConfig: async () => ({
        apiKey: "sk-secret",
        baseURL: "https://api.openai.com/v1",
        model: "gpt-5.4-mini",
      }),
    },
    gemini: {
      getStatus: async () => {
        if (keys.gemini === "unreadable") throw new Error("could not be decrypted");
        return status(keys.gemini);
      },
      resolveApiKey: async () => GEMINI_KEY,
    },
    selection: {
      get: async () => chosen,
      set: async (next) => {
        chosen = next;
      },
    },
  });
}

describe("which provider answers chat", () => {
  it.each([
    [{ openAi: true, gemini: true }, "openai", true],
    [{ openAi: true, gemini: false }, "openai", true],
    [{ openAi: false, gemini: true }, "gemini", true],
    [{ openAi: false, gemini: false }, null, false],
    [{ openAi: "unreadable", gemini: true }, "gemini", true],
    [{ openAi: true, gemini: "unreadable" }, "openai", true],
    [{ openAi: false, gemini: "unreadable" }, null, false],
  ] as const)("with keys %o and no choice, it is %s", async (keys, providerId, configured) => {
    const service = createService(keys);
    expect(await service.getStatus()).toEqual({ providerId, configured });
    expect((await service.resolveModel()) !== null).toBe(configured);
  });

  it("follows the user's choice, even when only the other one has a key", async () => {
    const service = createService({ openAi: true, gemini: false });
    expect(await service.select("gemini")).toEqual({
      providerId: "gemini",
      configured: false,
    });
    expect(await service.resolveModel()).toBeNull();
  });

  it("lets the user switch away from a provider whose saved key can't be read", async () => {
    const service = createService({ openAi: true, gemini: "unreadable" }, "gemini");
    expect(await service.getStatus()).toEqual({ providerId: "gemini", configured: false });
    expect(await service.select("openai")).toEqual({ providerId: "openai", configured: true });
  });
});

describe("a chat turn on Gemini", () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => vi.stubGlobal("fetch", fetchMock));
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
    vi.restoreAllMocks();
  });

  async function runTurn(messages: AgentStreamRequest["messages"]) {
    const sent: AgentChunkEnvelope[] = [];
    await new AgentService({
      chatProvider: createService({ openAi: false, gemini: true }),
    }).stream(
      {
        requestId: "r",
        chatId: "c",
        messages,
        context: buildCompactProjectContext(DEMO_PROJECT),
      },
      { send: (envelope) => sent.push(envelope) },
    );
    return sent.flatMap((envelope) =>
      envelope.type === "chunk" ? [envelope.chunk] : [],
    );
  }

  const ask = { id: "1", role: "user" as const, parts: [{ type: "text" as const, text: "Set the key to A" }] };

  it("calls Gemini 4 Neon with every tool and streams its tool call", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                role: "model",
                parts: [
                  { functionCall: { name: "setKey", args: { key: "A" } }, thoughtSignature: "sig" },
                ],
              },
              finishReason: "STOP",
            },
          ],
        })}\n\n`,
        { headers: { "content-type": "text/event-stream" } },
      ),
    );

    // The first turn was answered by OpenAI, before the user switched.
    const chunks = await runTurn([
      ask,
      {
        id: "2",
        role: "assistant",
        parts: [
          {
            type: "tool-setTempo",
            toolCallId: "call_1",
            state: "output-available",
            input: { tempo: 100 },
            output: { ok: true, tempo: 100 },
            callProviderMetadata: { openai: { itemId: "fc_1" } },
          },
        ],
      },
      { ...ask, id: "3" },
    ]);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain("/models/gemini-4-neon:streamGenerateContent");
    expect(new Headers(init!.headers).get("x-goog-api-key")).toBe(GEMINI_KEY);
    const body = JSON.parse(String(init!.body));
    expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: "low" });
    const declared = body.tools[0].functionDeclarations.map(
      ({ name }: { name: string }) => name,
    );
    expect(declared).toEqual(expect.arrayContaining(["generateAudio", "addLayer", "setKey"]));
    expect(chunks).toContainEqual(
      expect.objectContaining({
        type: "tool-input-available",
        toolName: "setKey",
        input: { key: "A" },
        // Google rejects the next step if this does not come back to it.
        providerMetadata: { google: { thoughtSignature: "sig" } },
      }),
    );
  });

  it("shows Google's reason for a failure without the key", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    fetchMock.mockResolvedValue(
      Response.json(
        { error: { code: 403, status: "PERMISSION_DENIED", message: `Key ${GEMINI_KEY} has no billing.` } },
        { status: 403 },
      ),
    );
    expect(await runTurn([ask])).toContainEqual({
      type: "error",
      errorText: "Key [REDACTED] has no billing.",
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain(GEMINI_KEY);
  });
});
