import { streamText, toUIMessageStream, type UIMessageChunk } from "ai";

import type { AgentStreamRequest } from "@composer/assistant/chat-request";
import { chatUsd } from "@composer/assistant/chat-prices";
import { buildChatStep } from "@composer/assistant/chat-step";
import { describeToolCallProblem } from "@composer/assistant/tool-call-problem";
import type { MusicProviderStatus } from "@composer/ai-music/music-provider";
import type { CloudClient } from "@composer/cloud/cloud-client";
import type { AgentChunkEnvelope, AgentStatus } from "@composer/desktop/shared/agent-chat";
import type { ReportSpend } from "@composer/desktop/shared/session-cost";

import type { ChatModel, ChatProviderService } from "./chat-provider-service";
import type { ComposerCredits } from "./composer-credits";

export type StreamTextFn = typeof streamText;

export interface AgentServiceDeps {
  chatProvider: Pick<ChatProviderService, "getStatus" | "resolveModel">;
  credits?: Pick<ComposerCredits, "activeClient">;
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

/** Whoever answers chat: Composer's server, or a provider that the user has a key for. */
interface Answerer {
  answer(request: AgentStreamRequest, signal: AbortSignal): Promise<AsyncIterable<UIMessageChunk>>;
  /** Removes secrets from text that is logged or shown. */
  redact: ChatModel["redact"];
}

function toSafeErrorMessage(error: unknown, redact: ChatModel["redact"]): string {
  const raw = error instanceof Error ? error.message : "Agent request failed.";
  const message =
    describeToolCallProblem(error) ?? redact(raw).slice(0, MAX_SAFE_ERROR_MESSAGE_CHARS);
  console.error("Composer agent stream failed:", message);
  return message;
}

export class AgentService {
  private readonly activeRequests = new Map<string, AbortController>();
  private readonly chatProvider: AgentServiceDeps["chatProvider"];
  private readonly credits: AgentServiceDeps["credits"];
  private readonly getMusicProviders: AgentServiceDeps["getMusicProviders"];
  private readonly onSpend: AgentServiceDeps["onSpend"];
  private readonly runStreamText: StreamTextFn;

  constructor(deps: AgentServiceDeps) {
    this.chatProvider = deps.chatProvider;
    this.credits = deps.credits;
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
    const answerer = await this.findAnswerer();
    const controller = new AbortController();
    this.activeRequests.set(request.requestId, controller);

    try {
      for await (const chunk of await answerer.answer(request, controller.signal)) {
        if (controller.signal.aborted) break;
        sender.send({ requestId: request.requestId, type: "chunk", chunk });
      }
      sender.send({ requestId: request.requestId, type: "done" });
    } catch (error) {
      if (controller.signal.aborted) {
        sender.send({ requestId: request.requestId, type: "done" });
        return;
      }
      const message = toSafeErrorMessage(error, answerer.redact);
      sender.send({ requestId: request.requestId, type: "error", message });
    } finally {
      this.activeRequests.delete(request.requestId);
    }
  }

  private async findAnswerer(): Promise<Answerer> {
    const server = await this.credits?.activeClient();
    if (server) return this.serverAnswerer(server);
    const chatModel = await this.chatProvider.resolveModel();
    if (chatModel) return this.providerAnswerer(chatModel);
    throw new AgentNotConfiguredError();
  }

  private serverAnswerer(server: Pick<CloudClient, "streamChat">): Answerer {
    return {
      redact: (text) => text,
      answer: async (step, signal) => {
        const { providerId, modelId, effort } = await this.chatProvider.getStatus();
        if (!providerId || !modelId) throw new AgentNotConfiguredError();
        const musicProviders = await this.getMusicProviders?.();
        return server.streamChat(
          { step, model: { providerId, modelId, effort }, musicProviders },
          signal,
        );
      },
    };
  }

  private providerAnswerer(chatModel: ChatModel): Answerer {
    const { model, providerOptions, redact } = chatModel;
    return {
      redact,
      answer: async (request, signal) => {
        const { stream } = this.runStreamText({
          model,
          providerOptions,
          ...(await buildChatStep(request, chatModel, await this.getMusicProviders?.())),
          abortSignal: signal,
          // The default logs the raw error. `toSafeErrorMessage` logs it without the key.
          onError: () => undefined,
          onEnd: ({ usage }) => {
            const modelId = typeof model === "string" ? model : model.modelId;
            this.onSpend?.({ kind: "chat", usd: chatUsd(modelId, usage) });
          },
        });
        return toUIMessageStream({
          stream,
          sendReasoning: true,
          onError: (error) => toSafeErrorMessage(error, redact),
        });
      },
    };
  }
}
