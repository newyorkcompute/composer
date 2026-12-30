import {
  InvalidToolInputError,
  simulateReadableStream,
  TypeValidationError,
  type TextStreamPart,
  type ToolSet,
} from "ai";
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

  it("counts a message once, however many tools it uses, and names no custom model", async () => {
    const count = vi.fn();
    const streamText = vi.fn(() => streamResult([textDelta]));
    const service = new AgentService({ chatProvider, streamText: streamText as never, count });

    await service.stream(baseRequest, { send: vi.fn() });
    const afterTool = { id: "m2", role: "assistant" as const, parts: [] };
    await service.stream(
      { ...baseRequest, messages: [...baseRequest.messages, afterTool] },
      { send: vi.fn() },
    );

    await vi.waitFor(() =>
      expect(count.mock.calls).toEqual([
        ["chat answered", { provider: "openai", model: "other", worked: true }],
      ]),
    );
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
        credits: { activeClient: async () => ({ streamChat, lyria: vi.fn() }) },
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
