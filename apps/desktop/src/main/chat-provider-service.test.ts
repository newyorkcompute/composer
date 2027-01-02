import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildCompactProjectContext } from "@/lib/agent/context";
import { DEMO_PROJECT } from "@composer/song/demo";
import type { AgentChunkEnvelope } from "@composer/desktop/shared/agent-chat";
import type { AgentStreamRequest } from "@composer/assistant/chat-request";
import {
  CHAT_EFFORTS,
  type ChatProviderId,
} from "@composer/assistant/chat-models";
import { DEFAULT_OPENAI_BASE_URL } from "@composer/desktop/shared/openai-settings";
import { DEFAULT_OPENAI_MODEL } from "@composer/assistant/chat-models";
import { AgentService, type AgentServiceDeps } from "./agent-service";
import type { StoredChatModelChoice } from "./chat-model-selection-store";
import { ChatProviderService } from "./chat-provider-service";
import { CodexChat } from "./codex/codex-chat";

const GEMINI_KEY = "gem-secret";
const CLAUDE_KEY = "sk-ant-secret";

type Key = boolean | "unreadable";

interface Setup {
  openAi?: Key;
  gemini?: Key;
  claude?: Key;
  codex?: boolean;
  chosen?: StoredChatModelChoice;
  openAiModel?: string;
  openAiBaseURL?: string;
  credits?: boolean;
}

function createService({
  openAi = false,
  gemini = false,
  claude = false,
  codex = false,
  chosen,
  openAiModel = DEFAULT_OPENAI_MODEL,
  openAiBaseURL = DEFAULT_OPENAI_BASE_URL,
  credits = false,
}: Setup) {
  const status = (key: Key) => ({
    configured: key === true,
    source: key ? ("stored" as const) : ("none" as const),
    secureStorageAvailable: true,
  });
  const keyService = (key: Key, value: string) => ({
    getStatus: async () => {
      if (key === "unreadable") throw new Error("could not be decrypted");
      return status(key);
    },
    resolveApiKey: async () => value,
  });
  return new ChatProviderService({
    openAi: {
      getStatus: async () => ({
        ...status(openAi),
        baseURL: openAiBaseURL,
        model: openAiModel,
        customBaseUrl: openAiBaseURL !== DEFAULT_OPENAI_BASE_URL,
      }),
      resolveConfig: async () => ({
        apiKey: "sk-secret",
        baseURL: openAiBaseURL,
        model: openAiModel,
      }),
    },
    gemini: keyService(gemini, GEMINI_KEY),
    anthropic: keyService(claude, CLAUDE_KEY),
    codex: { getStatus: async () => ({ configured: codex }), chat: new CodexChat({} as never) },
    credits: { activeClient: async () => (credits ? ({} as never) : null) },
    selection: {
      get: async () => chosen,
      set: async (next) => {
        chosen = next;
      },
    },
  });
}

async function modelIds(setup: Setup, id: ChatProviderId) {
  const { providers } = await createService(setup).getStatus();
  return providers.find((provider) => provider.id === id)!.models.map((model) => model.id);
}

describe("which model answers chat", () => {
  it.each([
    [{ openAi: true, gemini: true, claude: true }, "openai", "gpt-6.2-sol"],
    [{ gemini: true, claude: true }, "gemini", "gemini-4-neon"],
    [{ claude: true }, "anthropic", "claude-opus-5-6"],
    [{ claude: true, codex: true }, "anthropic", "claude-opus-5-6"],
    [{ codex: true }, "codex", "gpt-6.2-sol"],
    [{ openAi: "unreadable", gemini: true }, "gemini", "gemini-4-neon"],
    [{ openAi: true, gemini: "unreadable" }, "openai", "gpt-6.2-sol"],
    [{}, null, null],
    [{ gemini: "unreadable" }, null, null],
  ] as const)("with keys %o and no choice, it is %s", async (keys, providerId, modelId) => {
    const service = createService(keys);
    expect(await service.getStatus()).toMatchObject({
      providerId,
      modelId,
      configured: providerId !== null,
    });
    expect((await service.resolveModel()) !== null).toBe(providerId !== null);
  });

  it.each([
    ["openai", "gpt-6.3-astra"],
    ["anthropic", "claude-haiku-5-5"],
    ["gemini", "gemini-helium"],
  ] as const)("uses the %s model the user picked", async (providerId, modelId) => {
    const service = createService({ openAi: true, gemini: true, claude: true });
    expect(await service.select({ providerId, modelId })).toMatchObject({
      providerId,
      modelId,
      configured: true,
    });
    expect((await service.resolveModel())!.model).toMatchObject({ modelId });
  });

  it("keeps the user's choice when its key is gone, instead of paying another provider", async () => {
    const service = createService({
      openAi: true,
      gemini: "unreadable",
      chosen: { providerId: "gemini", modelId: "gemini-helium" },
    });
    expect(await service.getStatus()).toMatchObject({
      providerId: "gemini",
      configured: false,
    });
    expect(await service.resolveModel()).toBeNull();
    expect(
      await service.select({ providerId: "openai", modelId: "gpt-6-luna" }),
    ).toMatchObject({ providerId: "openai", configured: true });
  });

  it.each([undefined, "retired-model"])(
    "falls back to the provider's default when the saved model is %s",
    async (modelId) => {
      const service = createService({
        openAi: true,
        gemini: true,
        chosen: { providerId: "gemini", modelId },
      });
      expect(await service.getStatus()).toMatchObject({
        providerId: "gemini",
        modelId: "gemini-4-neon",
      });
    },
  );

  it("keeps the picked effort when the model changes, and starts from the model's own", async () => {
    const service = createService({ openAi: true, gemini: true });
    const luna = { providerId: "openai", modelId: "gpt-6-luna" } as const;
    const neon = { providerId: "gemini", modelId: "gemini-4-neon" } as const;
    expect(await service.select(luna)).toMatchObject({ effort: "medium" });
    expect(await service.select(neon)).toMatchObject({ effort: "low" });
    expect(await service.select({ ...neon, effort: "xhigh" })).toMatchObject({ effort: "xhigh" });
    expect(await service.select(luna)).toMatchObject({ ...luna, effort: "xhigh" });
  });

  it.each([
    ["a model it does not know", { openAiModel: "my-model" }],
    ["a custom endpoint", { openAiBaseURL: "http://localhost:1234/v1" }],
  ])("has no effort for %s", async (_, setup) => {
    const service = createService({
      ...setup,
      openAi: true,
      chosen: { providerId: "openai", effort: "high" },
    });
    expect(await service.getStatus()).toMatchObject({ configured: true, effort: null });
  });

  it("offers the OpenAI model named in Settings, and nothing else on a custom endpoint", async () => {
    expect(await modelIds({ openAi: true, openAiModel: "my-model" }, "openai")).toEqual([
      "my-model",
      "gpt-6.2-sol",
      "gpt-6.3-astra",
      "gpt-6-luna",
    ]);
    expect(
      await modelIds(
        { openAi: true, openAiModel: "my-model", openAiBaseURL: "http://localhost:1234/v1" },
        "openai",
      ),
    ).toEqual(["my-model"]);
  });
});

describe("a chat turn", () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => vi.stubGlobal("fetch", fetchMock));
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
    vi.restoreAllMocks();
  });

  async function sendTurn(
    messages: AgentStreamRequest["messages"],
    setup: Setup = { gemini: true },
    project = DEMO_PROJECT,
    onSpend?: AgentServiceDeps["onSpend"],
  ) {
    const sent: AgentChunkEnvelope[] = [];
    await new AgentService({
      chatProvider: createService(setup),
      onSpend,
    }).stream(
      {
        requestId: "r",
        chatId: "c",
        messages,
        context: buildCompactProjectContext(project),
      },
      { send: (envelope) => sent.push(envelope) },
    );
    return sent;
  }

  async function runTurn(...turn: Parameters<typeof sendTurn>) {
    const sent = await sendTurn(...turn);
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

  it("calls the picked Claude model with every tool, after a turn on Gemini", async () => {
    const events = [
      { type: "message_start", message: { id: "m", model: "claude-sonnet-5-6", role: "assistant", content: [], usage: { input_tokens: 1, output_tokens: 1 } } },
      { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "toolu_1", name: "setKey", input: {} } },
      { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: '{"key":"A"}' } },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 5 } },
      { type: "message_stop" },
    ];
    fetchMock.mockResolvedValue(
      new Response(
        events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""),
        { headers: { "content-type": "text/event-stream" } },
      ),
    );

    const chunks = await runTurn(
      [
        ask,
        {
          id: "2",
          role: "assistant",
          parts: [
            { type: "reasoning", text: "Thinking.", state: "done" },
            {
              type: "tool-setTempo",
              toolCallId: "gemini-call-1",
              state: "output-available",
              input: { tempo: 100 },
              output: { ok: true, tempo: 100 },
              callProviderMetadata: { google: { thoughtSignature: "sig" } },
            },
          ],
        },
        { ...ask, id: "3" },
      ],
      { claude: true, chosen: { providerId: "anthropic", modelId: "claude-sonnet-5-6" } },
    );

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("https://api.anthropic.com/v1/messages");
    expect(new Headers(init!.headers).get("x-api-key")).toBe(CLAUDE_KEY);
    const body = JSON.parse(String(init!.body));
    expect(body).toMatchObject({
      model: "claude-sonnet-5-6",
      output_config: { effort: "medium" },
      thinking: {
        type: "adaptive",
        block_binding: { prefix_mismatch_behavior: "drop_block" },
      },
    });
    // On the instructions and the last two messages from the user, not on the project
    // snapshot, which costs extra to store and is out of date after the next edit.
    expect(JSON.stringify(body).split('"cache_control"')).toHaveLength(4);
    expect(body.messages.at(-1).content.at(-1).cache_control).toBeUndefined();
    for (const { name, input_schema } of body.tools) {
      // Claude rejects a tool whose input is not a plain object.
      expect(input_schema.type, name).toBe("object");
      expect(Object.keys(input_schema), name).not.toEqual(
        expect.arrayContaining([expect.stringMatching(/^(anyOf|oneOf|allOf)$/)]),
      );
    }
    expect(body.tools.map(({ name }: { name: string }) => name)).toEqual(
      expect.arrayContaining(["generateAudio", "addLayer", "setKey"]),
    );
    expect(JSON.stringify(body.messages)).not.toContain("Thinking.");
    expect(chunks).toContainEqual(
      expect.objectContaining({
        type: "tool-input-available",
        toolName: "setKey",
        input: { key: "A" },
      }),
    );
  });

  describe.each([
    ["openai", { openAi: true }, "reasoning.effort"],
    ["anthropic", { claude: true }, "output_config.effort"],
    ["gemini", { gemini: true }, "generationConfig.thinkingConfig.thinkingLevel"],
  ] as const)("on %s", (providerId, keys, field) => {
    it.each(CHAT_EFFORTS)("asks for %s effort", async (effort) => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      fetchMock.mockImplementation(async () => new Response("{}", { status: 400 }));
      await runTurn([ask], { ...keys, chosen: { providerId, effort } });
      expect(JSON.parse(String(fetchMock.mock.calls[0]![1]!.body))).toHaveProperty(field, effort);
    });
  });

  it("asks OpenAI for no summary of its thinking", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    fetchMock.mockImplementation(async () => new Response("{}", { status: 400 }));
    await runTurn([ask], { openAi: true });
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]!.body)).reasoning).toEqual({
      effort: "medium",
    });
  });

  it("sends no effort to a custom OpenAI endpoint", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    fetchMock.mockImplementation(async () => new Response("{}", { status: 400 }));
    await runTurn([ask], {
      openAi: true,
      openAiBaseURL: "http://localhost:1234/v1",
      chosen: { providerId: "openai", effort: "high" },
    });
    expect(String(fetchMock.mock.calls[0]![1]!.body)).not.toContain('"effort"');
  });

  describe("after an edit", () => {
    const reply = {
      id: "2",
      role: "assistant" as const,
      parts: [{ type: "text" as const, text: "Done." }],
    };
    const MARK = /,"(?:cache_control|prompt_cache_breakpoint)":\{[^}]*\}/g;

    /** What a provider reads, in the order it reads it. */
    function promptOf(body: Record<string, unknown>): string {
      const { tools, system, systemInstruction, input, messages, contents } = body;
      return JSON.stringify([tools, system ?? systemInstruction, input ?? messages ?? contents]);
    }

    it.each([
      ["openai", { openAi: true }],
      ["anthropic", { claude: true }],
      ["gemini", { gemini: true }],
    ] as const)("repeats the conversation to %s word for word", async (_id, setup) => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      fetchMock.mockImplementation(async () => new Response("{}", { status: 400 }));
      await runTurn([ask], setup);
      await runTurn([ask, reply, { ...ask, id: "3" }], setup, { ...DEMO_PROJECT, tempo: 97 });

      const [first, second] = fetchMock.mock.calls.map(([, init]) =>
        promptOf(JSON.parse(String(init!.body))),
      );
      const stable = first!.replace(MARK, "").split("<project_snapshot>\\n")[0]!;
      expect(stable).toContain("Set the key to A");
      const beforeSnapshot = stable.slice(0, stable.lastIndexOf("Set the key to A") + 16);
      expect(second!.replace(MARK, "").startsWith(beforeSnapshot)).toBe(true);
      expect(second!.split("<project_snapshot>\\n")).toHaveLength(2);
      expect(second).toContain("Tempo: 97 BPM");
    });

    it.each([
      ["openai", { openAi: true }],
      ["anthropic", { claude: true }],
      ["gemini", { gemini: true }],
    ] as const)("shows %s the project after the tool call that changed it", async (_id, setup) => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      fetchMock.mockImplementation(async () => new Response("{}", { status: 400 }));
      const call = {
        id: "2",
        role: "assistant" as const,
        parts: [
          {
            type: "tool-setTempo" as const,
            toolCallId: "call-1",
            state: "output-available" as const,
            input: { tempo: 97 },
            output: { status: "tempo-changed" },
          },
        ],
      };
      await runTurn([ask, call], setup, { ...DEMO_PROJECT, tempo: 97 });
      const prompt = promptOf(JSON.parse(String(fetchMock.mock.calls[0]![1]!.body)));
      const result = prompt.lastIndexOf("tempo-changed");
      expect(result).toBeGreaterThan(prompt.lastIndexOf("Set the key to A"));
      expect(prompt.lastIndexOf("Tempo: 97 BPM")).toBeGreaterThan(result);
      expect(prompt.split("Tempo: 97 BPM")).toHaveLength(2);
    });

    it("has OpenAI store only what it marks, and sends no marks to another endpoint", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      fetchMock.mockImplementation(async () => new Response("{}", { status: 400 }));
      const messages = [ask, reply, { ...ask, id: "3" }];
      await runTurn(messages, { openAi: true });
      await runTurn(messages, { openAi: true, openAiBaseURL: "http://localhost:1234/v1" });

      const [openAi, other] = fetchMock.mock.calls.map(([, init]) => String(init!.body));
      expect(openAi!.split('"prompt_cache_breakpoint"')).toHaveLength(4);
      // Otherwise it also stores the end, which is the project.
      expect(openAi).toContain('"prompt_cache_options":{"mode":"explicit"}');
      expect(other).not.toContain("prompt_cache");
    });

    it("has Claude keep the instructions for an hour, and counts what that costs", async () => {
      const onSpend = vi.fn();
      const events = [
        {
          type: "message_start",
          message: {
            id: "msg_1",
            model: "claude-opus-5-6",
            role: "assistant",
            content: [],
            usage: {
              input_tokens: 1_000,
              cache_read_input_tokens: 0,
              cache_creation_input_tokens: 41_000,
              cache_creation: { ephemeral_5m_input_tokens: 1_000, ephemeral_1h_input_tokens: 40_000 },
            },
          },
        },
        { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 100 } },
        { type: "message_stop" },
      ];
      fetchMock.mockImplementation(
        async () =>
          new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""), {
            headers: { "content-type": "text/event-stream" },
          }),
      );
      await runTurn([ask], { claude: true }, DEMO_PROJECT, onSpend);

      const body = JSON.parse(String(fetchMock.mock.calls[0]![1]!.body));
      expect(body.system.at(-1).cache_control).toEqual({ type: "ephemeral", ttl: "1h" });
      expect(JSON.stringify(body.messages)).not.toContain('"ttl"');
      // $0.004 new, $0.005 for five minutes, $0.32 for an hour, and $0.002 for the answer.
      expect(onSpend).toHaveBeenCalledWith({ kind: "chat", usd: expect.closeTo(0.331, 5) });
    });
  });

  it("shows Google's reason for a failure without the key", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    fetchMock.mockResolvedValue(
      Response.json(
        { error: { code: 403, status: "PERMISSION_DENIED", message: `Key ${GEMINI_KEY} has no billing.` } },
        { status: 403 },
      ),
    );
    expect(await sendTurn([ask])).toContainEqual({
      requestId: "r",
      type: "error",
      message: "Key [REDACTED] has no billing.",
      isConnectionLost: false,
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain(GEMINI_KEY);
  });
});

describe("paying with Composer credits", () => {
  it("offers every model without a key, and leaves out one from a custom endpoint", async () => {
    const service = createService({
      openAi: true,
      openAiModel: "my-llama",
      openAiBaseURL: "http://localhost:8080/v1",
      chosen: { providerId: "openai", modelId: "my-llama", effort: "low" },
      credits: true,
    });
    const status = await service.getStatus();
    expect(status).toMatchObject({
      configured: true,
      paysWithCredits: true,
      providerId: "openai",
      modelId: DEFAULT_OPENAI_MODEL,
      effort: "low",
    });
    // Dictation still goes by the keys.
    expect(status.providers.map(({ configured }) => configured)).toEqual([true, false, false]);
  });

  it("has a default model for someone who never picked one", async () => {
    // Credits pay for chat even when there is a key, so the key doesn't decide.
    for (const keys of [{}, { openAi: true }]) {
      expect(await createService({ ...keys, credits: true }).getStatus()).toMatchObject({
        configured: true,
        providerId: "anthropic",
        modelId: "claude-opus-5-6",
      });
    }
  });
});
