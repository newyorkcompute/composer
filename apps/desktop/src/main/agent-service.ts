import {
  streamText,
  toUIMessageStream,
  type TextStreamPart,
  type ToolSet,
  type UIMessageChunk,
} from "ai";

import type { AgentStreamRequest } from "@composer/assistant/chat-request";
import { chatUsd } from "@composer/assistant/chat-prices";
import { CHATGPT_PLAN } from "@composer/assistant/chat-models";
import { buildChatStep } from "@composer/assistant/chat-step";
import type { MusicProviderStatus } from "@composer/ai-music/music-provider";
import type { CloudClient } from "@composer/cloud/cloud-client";
import type { AgentChunkEnvelope, AgentStatus } from "@composer/desktop/shared/agent-chat";
import type { ReportSpend } from "@composer/desktop/shared/session-cost";

import { describeChatFailure, type ChatFailure, type ChatService } from "./chat-failure";
import type { ChatModel, ChatProviderService } from "./chat-provider-service";
import { keepNotesAs, returnNotesFrom } from "./chatgpt-notes";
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
      "Nothing can answer chat yet. Open Settings (Cmd/Ctrl+,) and sign in with ChatGPT, or add an OpenAI, Claude or Gemini API key.",
    );
    this.name = "AgentNotConfiguredError";
  }
}

export interface AgentChunkSender {
  send(envelope: AgentChunkEnvelope): void;
}

interface Answerer extends ChatService {
  answer(request: AgentStreamRequest, signal: AbortSignal): Promise<AsyncIterable<UIMessageChunk>>;
}

/** Logs the failure too, without the key. */
function reportFailure(error: unknown, service: ChatService): ChatFailure {
  const failure = describeChatFailure(error, service);
  console.error("Composer agent stream failed:", failure.message);
  return failure;
}

/** Ends the stream at an error. As a chunk, it would keep only its message. */
function throwingErrors() {
  return new TransformStream<TextStreamPart<ToolSet>, TextStreamPart<ToolSet>>({
    transform(part, controller) {
      if (part.type === "error") throw part.error;
      controller.enqueue(part);
    },
  });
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
    // Before anything is awaited, so that a stop always finds it.
    const controller = new AbortController();
    this.activeRequests.set(request.requestId, controller);
    const answerer = await this.findAnswerer().catch((error: unknown) => {
      this.activeRequests.delete(request.requestId);
      throw error;
    });

    try {
      controller.signal.throwIfAborted();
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
      sender.send({ requestId: request.requestId, type: "error", ...reportFailure(error, answerer) });
    } finally {
      this.activeRequests.delete(request.requestId);
    }
  }

  private async findAnswerer(): Promise<Answerer> {
    const { providerId } = await this.chatProvider.getStatus();
    const server = providerId !== CHATGPT_PLAN && (await this.credits?.activeClient());
    if (server) return this.serverAnswerer(server);
    const chatModel = await this.chatProvider.resolveModel();
    if (chatModel) return this.providerAnswerer(chatModel);
    throw new AgentNotConfiguredError();
  }

  private serverAnswerer(server: Pick<CloudClient, "streamChat">): Answerer {
    return {
      name: "Composer's server",
      redact: (text) => text,
      answer: async (step, signal) => {
        const { providerId, modelId, effort } = await this.chatProvider.getStatus();
        if (!providerId || providerId === CHATGPT_PLAN || !modelId) throw new AgentNotConfiguredError();
        const musicProviders = await this.getMusicProviders?.();
        return server.streamChat(
          { step, model: { providerId, modelId, effort }, musicProviders },
          signal,
        );
      },
    };
  }

  private providerAnswerer(chatModel: ChatModel): Answerer {
    const { model, providerOptions, planNotes } = chatModel;
    const service: ChatService = { name: chatModel.providerName, redact: chatModel.redact };
    return {
      ...service,
      answer: async (request, signal) => {
        const step = planNotes
          ? { ...request, messages: returnNotesFrom(planNotes, request.messages) }
          : request;
        const { stream } = this.runStreamText({
          model,
          providerOptions,
          ...(await buildChatStep(step, chatModel, await this.getMusicProviders?.())),
          abortSignal: signal,
          // OpenAI asks apps not to repeat requests on a plan by themselves.
          ...(planNotes && { maxRetries: 0 }),
          // The default logs the raw error. `reportFailure` logs it without the key.
          onError: () => undefined,
          onEnd: ({ usage }) => {
            if (planNotes) return;
            const modelId = typeof model === "string" ? model : model.modelId;
            this.onSpend?.({ kind: "chat", usd: chatUsd(modelId, usage) });
          },
        });
        const chunks = toUIMessageStream({
          stream: stream.pipeThrough(throwingErrors()),
          sendReasoning: true,
          onError: (error) => reportFailure(error, service).message,
        });
        if (!planNotes) return chunks;
        return chunks.pipeThrough(
          new TransformStream<UIMessageChunk, UIMessageChunk>({
            transform: (chunk, controller) => controller.enqueue(keepNotesAs(planNotes, chunk)),
          }),
        );
      },
    };
  }
}
