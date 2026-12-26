import { streamText, toUIMessageStream } from "ai";

import type { AgentStreamRequest } from "@composer/assistant/chat-request";
import { chatUsd } from "@composer/assistant/chat-prices";
import { buildChatStep } from "@composer/assistant/chat-step";
import type { MusicProviderStatus } from "@composer/ai-music/music-provider";
import type { AgentChunkEnvelope, AgentStatus } from "@composer/desktop/shared/agent-chat";
import type { ReportSpend } from "@composer/desktop/shared/session-cost";

import type { ChatModel, ChatProviderService } from "./chat-provider-service";

export type StreamTextFn = typeof streamText;

export interface AgentServiceDeps {
  chatProvider: Pick<ChatProviderService, "getStatus" | "resolveModel">;
  getMusicProviders?: () => Promise<MusicProviderStatus>;
  onSpend?: ReportSpend;
  streamText?: StreamTextFn;
}

export class AgentNotConfiguredError extends Error {
  constructor() {
    super(
      "No API key is configured for chat. Open Settings (Cmd/Ctrl+,) and add an OpenAI, Claude or Gemini API key to use Composer chat.",
    );
    this.name = "AgentNotConfiguredError";
  }
}

export interface AgentChunkSender {
  send(envelope: AgentChunkEnvelope): void;
}

const MAX_SAFE_ERROR_MESSAGE_CHARS = 240;

function toSafeErrorMessage(error: unknown, { redact }: ChatModel): string {
  const raw = error instanceof Error ? error.message : "Agent request failed.";
  const message = redact(raw).slice(0, MAX_SAFE_ERROR_MESSAGE_CHARS);
  console.error("Composer agent stream failed:", message);
  return message;
}

export class AgentService {
  private readonly activeRequests = new Map<string, AbortController>();
  private readonly chatProvider: AgentServiceDeps["chatProvider"];
  private readonly getMusicProviders: AgentServiceDeps["getMusicProviders"];
  private readonly onSpend: AgentServiceDeps["onSpend"];
  private readonly runStreamText: StreamTextFn;

  constructor(deps: AgentServiceDeps) {
    this.chatProvider = deps.chatProvider;
    this.getMusicProviders = deps.getMusicProviders;
    this.onSpend = deps.onSpend;
    this.runStreamText = deps.streamText ?? streamText;
  }

  getStatus(): Promise<AgentStatus> {
    return this.chatProvider.getStatus();
  }

  abort(requestId: string): void {
    this.activeRequests.get(requestId)?.abort();
    this.activeRequests.delete(requestId);
  }

  /** Streams one agent turn, forwarding UI message chunks to the sender. */
  async stream(
    request: AgentStreamRequest,
    sender: AgentChunkSender,
  ): Promise<void> {
    const chatModel = await this.chatProvider.resolveModel();
    if (!chatModel) {
      throw new AgentNotConfiguredError();
    }

    const controller = new AbortController();
    this.activeRequests.set(request.requestId, controller);

    try {
      const result = this.runStreamText({
        model: chatModel.model,
        providerOptions: chatModel.providerOptions,
        ...(await buildChatStep(request, chatModel, await this.getMusicProviders?.())),
        abortSignal: controller.signal,
        // The default logs the raw error. `toSafeErrorMessage` logs it without the key.
        onError: () => undefined,
        onEnd: ({ usage }) => {
          const { model } = chatModel;
          const modelId = typeof model === "string" ? model : model.modelId;
          this.onSpend?.({ kind: "chat", usd: chatUsd(modelId, usage) });
        },
      });

      for await (const chunk of toUIMessageStream({
        stream: result.stream,
        sendReasoning: true,
        onError: (error) => toSafeErrorMessage(error, chatModel),
      })) {
        if (controller.signal.aborted) break;
        sender.send({ requestId: request.requestId, type: "chunk", chunk });
      }
      sender.send({ requestId: request.requestId, type: "done" });
    } catch (error) {
      if (controller.signal.aborted) {
        sender.send({ requestId: request.requestId, type: "done" });
        return;
      }
      const message = toSafeErrorMessage(error, chatModel);
      sender.send({ requestId: request.requestId, type: "error", message });
    } finally {
      this.activeRequests.delete(request.requestId);
    }
  }
}
