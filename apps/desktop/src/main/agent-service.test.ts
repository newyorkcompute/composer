import {
  InvalidToolInputError,
  simulateReadableStream,
  TypeValidationError,
  type TextStreamPart,
  type ToolSet,
} from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AGENT_TOOL_DEFINITIONS } from "@composer/assistant/agent-tools";
import type { AgentStreamRequest } from "@composer/assistant/chat-request";
import { buildCompactProjectContext } from "@/lib/agent/context";
import { CloudError, type CloudClient } from "@composer/cloud/cloud-client";
import { DEMO_PROJECT } from "@composer/song/demo";
import {
  AgentNotConfiguredError,
  AgentService,
} from "./agent-service";

const baseRequest: AgentStreamRequest = {
  requestId: "req-1",
  chatId: "chat-1",
  messages: [
    {
      id: "m1",
      role: "user",
      parts: [{ type: "text", text: "hello" }],
    },
  ],
  context: buildCompactProjectContext(DEMO_PROJECT),
};

const textDelta = { type: "text-delta", id: "m2", text: "hi" } as const;

function streamResult(parts: TextStreamPart<ToolSet>[]) {
  return { stream: simulateReadableStream({ chunks: parts }) };
}

const chatModel = {
  providerName: "OpenAI",
  model: "test-model",
  summarizer: { model: "test-small-model" },
  redact: (text: string) => text.replaceAll("sk-super-secret", "[REDACTED]"),
};
const chatProvider = {
  getStatus: async () => ({
    providerId: "openai" as const,
    modelId: "gpt-6.2-sol",
    effort: "medium" as const,
    configured: true,
    paysWithCredits: false,
    providers: [],
  }),
  resolveModel: async () => chatModel,
};

describe("AgentService", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("tells the model about the project and the active music provider", async () => {
    const streamText = vi.fn().mockReturnValue(streamResult([textDelta]));
    const service = new AgentService({
      chatProvider,
      getMusicProviders: async () => ({
        activeProviderId: "lyria",
        configuredProviderIds: ["lyria"],
      }),
      streamText,
    });

    await service.stream(baseRequest, { send: vi.fn() });

    const { instructions, messages, tools } = streamText.mock.calls[0]![0];
    expect(instructions.content).toContain("Google Lyria");
    expect(messages.at(-1).content).toContain(DEMO_PROJECT.name);
    expect(tools.generateAudio).toBeDefined();
  });

  describe("a long chat", () => {
    const messages: AgentStreamRequest["messages"] = [
      { id: "u0", role: "user", parts: [{ type: "text", text: "No vocals" }] },
      { id: "a0", role: "assistant", parts: [{ type: "text", text: "word ".repeat(40_000) }], metadata: { inputTokens: 95_000 } },
      { id: "u1", role: "user", parts: [{ type: "text", text: "Add drums" }] },
    ];
    const usage = {
      inputTokens: { total: 20_000, noCache: 20_000, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 500, text: 500, reasoning: 0 },
    };

    async function answerWith(doGenerate: MockLanguageModelV4["doGenerate"]) {
      const summarizer = { model: new MockLanguageModelV4({ modelId: "gpt-6-luna", doGenerate }) };
      const streamText = vi.fn().mockReturnValue(streamResult([{ type: "start" }, textDelta] as TextStreamPart<ToolSet>[]));
      const onSpend = vi.fn();
      const send = vi.fn();
      const service = new AgentService({
        chatProvider: { ...chatProvider, resolveModel: async () => ({ ...chatModel, summarizer }) },
        streamText,
        onSpend,
      });
      await service.stream({ ...baseRequest, messages }, { send });
      const chunks = send.mock.calls.flatMap(([{ chunk }]) => (chunk ? [chunk] : []));
      return { asked: JSON.stringify(streamText.mock.calls[0]![0].messages), chunks, onSpend };
    }

    it("is summarized first, and the cost is counted", async () => {
      const { asked, chunks, onSpend } = await answerWith(async () => ({
        content: [{ type: "text", text: "Wants no vocals." }],
        finishReason: { unified: "stop", raw: undefined },
        usage,
        warnings: [],
      }));
      expect(chunks[1]).toMatchObject({ type: "data-summary", data: { text: "Wants no vocals.", keepFromId: "u1" } });
      expect(asked).toContain("Wants no vocals.");
      expect(asked).not.toContain("word word");
      expect(onSpend).toHaveBeenCalledExactlyOnceWith({ kind: "chat", usd: 0.00225 });
    });

    it("goes on as it is if that fails", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const { asked, chunks } = await answerWith(async () => {
        throw new Error("No such model for sk-super-secret");
      });
      expect(asked).toContain("word word");
      expect(chunks).toContainEqual(expect.objectContaining({ type: "text-delta" }));
      expect(log.mock.calls.flat().join(" ")).not.toContain("sk-super-secret");
    });
  });

  describe("counting answers", () => {
    const toolCall = { type: "tool-call", toolCallId: "t1", toolName: "readProject", input: {} } as const;

    function countingService(options: Partial<ConstructorParameters<typeof AgentService>[0]>) {
      const count = vi.fn();
      return { count, service: new AgentService({ chatProvider, count, ...options }) };
    }

    it("counts a message once, at the end of the steps that follow its tools", async () => {
      const streamText = vi
        .fn()
        .mockReturnValueOnce(streamResult([toolCall as never]))
        .mockReturnValueOnce(streamResult([textDelta]));
      const { count, service } = countingService({ streamText });

      await service.stream(baseRequest, { send: vi.fn() });
      await service.stream(baseRequest, { send: vi.fn() });

      await vi.waitFor(() =>
        expect(count.mock.calls).toEqual([
          ["chat answered", { provider: "openai", model: "gpt-6.2-sol", worked: true }],
        ]),
      );
    });

    it("counts one failure when the step after a tool fails", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const streamText = vi
        .fn()
        .mockReturnValueOnce(streamResult([toolCall as never]))
        .mockReturnValueOnce(streamResult([{ type: "error", error: new Error("down") }]));
      const { count, service } = countingService({ streamText });

      await service.stream(baseRequest, { send: vi.fn() });
      await service.stream(baseRequest, { send: vi.fn() });

      await vi.waitFor(() =>
        expect(count.mock.calls).toEqual([["chat answered", expect.objectContaining({ worked: false })]]),
      );
    });

    it.each(["stop", "length"] as const)("counts a failure when nothing came before the end: %s", async (finishReason) => {
      const silent = simulateReadableStream({ chunks: [{ type: "finish" as const, finishReason }] });
      const { count, service } = countingService({
        credits: { activeClient: async () => ({ streamChat: async () => silent }) as unknown as CloudClient },
      });

      await service.stream(baseRequest, { send: vi.fn() });

      await vi.waitFor(() =>
        expect(count.mock.calls).toEqual([["chat answered", expect.objectContaining({ worked: false })]]),
      );
    });

    it.each([
      ["text that was cut off", { type: "text", text: "I’ll make the cho" }, false],
      ["a tool", { type: "tool-setTempo", toolCallId: "call-1", state: "output-available", input: {}, output: {} }, true],
    ] as const)("knows whether nothing more is fine: after %s", async (_, part, worked) => {
      const silent = simulateReadableStream({ chunks: [{ type: "finish" as const, finishReason: "stop" as const }] });
      const { count, service } = countingService({
        credits: { activeClient: async () => ({ streamChat: async () => silent }) as unknown as CloudClient },
      });
      const reply = { id: "m2", role: "assistant" as const, parts: [{ type: "step-start" as const }, part] };

      await service.stream({ ...baseRequest, messages: [...baseRequest.messages, reply] }, { send: vi.fn() });

      await vi.waitFor(() =>
        expect(count.mock.calls).toEqual([["chat answered", expect.objectContaining({ worked })]]),
      );
    });

    it("counts a failure that Composer's server sends inside the answer", async () => {
      const failing = simulateReadableStream({ chunks: [{ type: "error" as const, errorText: "Cut off" }] });
      const { count, service } = countingService({
        credits: { activeClient: async () => ({ streamChat: async () => failing }) as unknown as CloudClient },
      });

      await service.stream(baseRequest, { send: vi.fn() });

      await vi.waitFor(() =>
        expect(count.mock.calls).toEqual([["chat answered", expect.objectContaining({ worked: false })]]),
      );
    });

    it("never names a model that someone typed in, even when it is offered", async () => {
      const own = { id: "my-private-model", name: "my-private-model" };
      const { count, service } = countingService({
        chatProvider: {
          ...chatProvider,
          getStatus: async () => ({
            ...(await chatProvider.getStatus()),
            modelId: own.id,
            providers: [{ id: "openai" as const, configured: true, models: [own] }],
          }),
        },
        streamText: vi.fn().mockReturnValue(streamResult([textDelta])),
      });

      await service.stream(baseRequest, { send: vi.fn() });

      await vi.waitFor(() =>
        expect(count).toHaveBeenCalledWith("chat answered", { provider: "openai", model: "other", worked: true }),
      );
    });

    it("names the model that answered, not one picked meanwhile", async () => {
      let modelId = "gpt-6.2-sol";
      const { count, service } = countingService({
        chatProvider: {
          ...chatProvider,
          getStatus: async () => ({ ...(await chatProvider.getStatus()), modelId }),
        },
        streamText: vi.fn().mockReturnValue(streamResult([textDelta])),
      });

      await service.stream(baseRequest, { send: () => (modelId = "gpt-6.3-astra") });

      await vi.waitFor(() =>
        expect(count).toHaveBeenCalledWith("chat answered", expect.objectContaining({ model: "gpt-6.2-sol" })),
      );
    });
  });

  it("uses resolved config per stream without restart", async () => {
    let configured = false;
    const streamText = vi.fn().mockReturnValue(streamResult([textDelta]));
    const service = new AgentService({
      chatProvider: {
        ...chatProvider,
        resolveModel: async () => (configured ? chatModel : null),
      },
      streamText,
    });

    await expect(
      service.stream(baseRequest, { send: vi.fn() }),
    ).rejects.toBeInstanceOf(AgentNotConfiguredError);

    configured = true;
    const send = vi.fn();
    await service.stream(baseRequest, { send });

    expect(streamText).toHaveBeenCalledWith(
      expect.objectContaining({
        model: expect.anything(),
      }),
    );
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ type: "done", requestId: "req-1" }),
    );
  });

  it("reports what a reply cost", async () => {
    const onSpend = vi.fn();
    const streamText = vi.fn().mockReturnValue(streamResult([textDelta]));
    const service = new AgentService({
      chatProvider: {
        ...chatProvider,
        resolveModel: async () => ({ ...chatModel, model: "gpt-6.2-sol" }),
      },
      onSpend,
      streamText,
    });
    await service.stream(baseRequest, { send: vi.fn() });

    streamText.mock.calls[0]![0].onEnd({
      usage: { inputTokens: 100_000, outputTokens: 1_000, inputTokenDetails: {} },
    });
    expect(onSpend).toHaveBeenCalledExactlyOnceWith({
      kind: "chat",
      usd: expect.closeTo(0.21),
    });
  });

  it("counts no cost for a reply that a subscription pays", async () => {
    const onSpend = vi.fn();
    const streamText = vi.fn().mockReturnValue(streamResult([textDelta]));
    const service = new AgentService({
      chatProvider: { ...chatProvider, resolveModel: async () => ({ ...chatModel, model: "gpt-6.2-sol", isInPlan: true }) },
      onSpend,
      streamText,
    });
    await service.stream(baseRequest, { send: vi.fn() });
    streamText.mock.calls[0]![0].onEnd({ usage: { inputTokens: 100_000, outputTokens: 1_000, inputTokenDetails: {} } });
    expect(onSpend).not.toHaveBeenCalled();
  });

  it("redacts API keys from stream errors", async () => {
    const streamText = vi.fn().mockImplementation(() => {
      throw new Error("Authorization Bearer sk-super-secret failed");
    });
    const send = vi.fn();
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const service = new AgentService({
      chatProvider,
      streamText,
    });

    await service.stream(baseRequest, { send });

    expect(send).toHaveBeenCalledWith({
      requestId: "req-1",
      type: "error",
      message: expect.not.stringContaining("sk-super-secret"),
      isConnectionLost: false,
    });
    expect(consoleError).toHaveBeenCalledWith(
      "Composer agent stream failed:",
      expect.not.stringContaining("sk-super-secret"),
    );
  });

  it("says when the connection was lost partway through a reply", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const closed = Object.assign(new Error("other side closed"), { code: "UND_ERR_SOCKET" });
    const error = new Error("Failed to process successful response", { cause: closed });
    const service = new AgentService({
      chatProvider,
      streamText: vi.fn().mockReturnValue(streamResult([textDelta, { type: "error", error }])),
    });
    const send = vi.fn();
    await service.stream(baseRequest, { send });
    expect(send).toHaveBeenLastCalledWith({
      requestId: "req-1",
      type: "error",
      message: "The connection to OpenAI was lost before the reply was finished.",
      isConnectionLost: true,
    });
  });

  it("tells the chat what is wrong with a tool call, not the raw error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const toolCall = { toolCallId: "call-1", toolName: "trimClip", input: { clipId: "clip-1" } };
    const { error } = AGENT_TOOL_DEFINITIONS.trimClip.inputSchema.safeParse(toolCall.input);
    const problem = new InvalidToolInputError({
      toolName: toolCall.toolName,
      toolInput: JSON.stringify(toolCall.input),
      cause: new TypeValidationError({ value: toolCall.input, cause: error }),
    });
    const service = new AgentService({
      chatProvider,
      streamText: vi.fn().mockReturnValue(
        streamResult([{ type: "tool-call", ...toolCall, dynamic: true, invalid: true, error: problem }]),
      ),
    });
    const send = vi.fn();
    await service.stream(baseRequest, { send });
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        chunk: expect.objectContaining({
          type: "tool-input-error",
          errorText: "Give a new start, a new end or a new length for the clip.",
        }),
      }),
    );
  });

  it("lets only the newest try of a request answer", async () => {
    let endFirst = () => {};
    const streamText = vi
      .fn()
      .mockReturnValueOnce({
        stream: new ReadableStream({
          start(controller) {
            endFirst = () => controller.close();
          },
        }),
      })
      .mockReturnValueOnce(streamResult([textDelta]));
    const service = new AgentService({
      chatProvider,
      getMusicProviders: async () => ({ activeProviderId: "lyria", configuredProviderIds: ["lyria"] }),
      streamText,
    });
    const send = vi.fn();
    const first = service.stream(baseRequest, { send });
    await vi.waitFor(() => expect(streamText).toHaveBeenCalledOnce());
    service.abort("req-1");
    const second = service.stream(baseRequest, { send });
    endFirst();
    await Promise.all([first, second]);
    expect(send.mock.calls.map(([envelope]) => envelope.type)).toEqual(["chunk", "done"]);
  });

  it("stops every answer when its window closes", async () => {
    const signals: AbortSignal[] = [];
    const streamText = vi.fn().mockImplementation(({ abortSignal }: { abortSignal: AbortSignal }) => {
      signals.push(abortSignal);
      return {
        stream: new ReadableStream({
          start: (controller) => abortSignal.addEventListener("abort", () => controller.close()),
        }),
      };
    });
    const service = new AgentService({ chatProvider, streamText });
    const answers = ["one", "two"].map((requestId) =>
      service.stream({ ...baseRequest, requestId }, { send: vi.fn() }),
    );
    await vi.waitFor(() => expect(signals).toHaveLength(2));

    service.abortAll();
    await Promise.all(answers);
    expect(signals.every(({ aborted }) => aborted)).toBe(true);
  });

  it("sends done when the stream is aborted mid-turn", async () => {
    const streamText = vi.fn().mockImplementation(({ abortSignal }) => ({
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue(textDelta);
          abortSignal.addEventListener(
            "abort",
            () => controller.error(new DOMException("aborted", "AbortError")),
            { once: true },
          );
        },
      }),
    }));
    const send = vi.fn();
    const service = new AgentService({
      chatProvider,
      streamText,
    });

    const streamPromise = service.stream(baseRequest, { send });
    await vi.waitFor(() => {
      expect(send).toHaveBeenCalled();
    });
    service.abort("req-1");
    await streamPromise;

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ type: "done", requestId: "req-1" }),
    );
  });

  describe("with Composer credits", () => {
    const withServer = (streamChat: CloudClient["streamChat"]) => {
      const onSpend = vi.fn();
      const streamText = vi.fn();
      const service = new AgentService({
        chatProvider: { ...chatProvider, resolveModel: async () => null },
        credits: { activeClient: async () => ({ streamChat, transcribe: vi.fn(), lyria: vi.fn() }) },
        getMusicProviders: async () => ({ activeProviderId: "lyria", configuredProviderIds: ["lyria"] }),
        onSpend,
        streamText,
      });
      return { service, onSpend, streamText };
    };

    it("has our server answer, without a key", async () => {
      const chunk = { type: "text-delta", id: "1", delta: "hi" } as const;
      const streamChat = vi.fn(async () => simulateReadableStream({ chunks: [chunk] }));
      const { service, onSpend, streamText } = withServer(streamChat);
      const send = vi.fn();
      await service.stream(baseRequest, { send });

      expect(streamChat).toHaveBeenCalledExactlyOnceWith(
        {
          step: baseRequest,
          model: { providerId: "openai", modelId: "gpt-6.2-sol", effort: "medium" },
          musicProviders: { activeProviderId: "lyria", configuredProviderIds: ["lyria"] },
        },
        expect.any(AbortSignal),
      );
      expect(send.mock.calls.map(([envelope]) => envelope)).toEqual([
        { requestId: "req-1", type: "chunk", chunk },
        { requestId: "req-1", type: "done" },
      ]);
      expect(streamText).not.toHaveBeenCalled();
      expect(onSpend).not.toHaveBeenCalled();
    });

    it("shows why our server said no", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const message = "AI is paused for everyone right now. Your credits are safe.";
      const { service } = withServer(async () => {
        throw new CloudError("spending_cap", message);
      });
      const send = vi.fn();
      await service.stream(baseRequest, { send });
      expect(send).toHaveBeenCalledExactlyOnceWith({
        requestId: "req-1",
        type: "error",
        message,
        isConnectionLost: false,
      });
    });
  });
});
