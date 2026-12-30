import {
  streamText,
  toUIMessageStream,
  type TextStreamPart,
  type ToolSet,
  type UIMessageChunk,
} from "ai";

import { CHAT_MODELS, CHATGPT_PLAN } from "@composer/assistant/chat-models";
import type { AgentStreamRequest } from "@composer/assistant/chat-request";
import { chatUsd } from "@composer/assistant/chat-prices";
import { buildChatStep } from "@composer/assistant/chat-step";
import type { MusicProviderStatus } from "@composer/ai-music/music-provider";
import type { CloudClient } from "@composer/cloud/cloud-client";
import type { AgentChunkEnvelope, AgentStatus } from "@composer/desktop/shared/agent-chat";
import type { ReportSpend } from "@composer/desktop/shared/session-cost";

import { describeChatFailure, type ChatFailure, type ChatService } from "./chat-failure";
import type { ChatModel, ChatProviderService } from "./chat-provider-service";
import { keepNotesAs, returnNotesFrom } from "./chatgpt-notes";
import type { ComposerCredits } from "./composer-credits";
import type { CountUsage } from "./reports";

export type StreamTextFn = typeof streamText;

export interface AgentServiceDeps {
  chatProvider: Pick<ChatProviderService, "getStatus" | "resolveModel">;
  credits?: Pick<ComposerCredits, "activeClient">;
  getMusicProviders?: () => Promise<MusicProviderStatus>;
  onSpend?: ReportSpend;
  count?: CountUsage;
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

/** People can type in the name of a model of their own, which is not ours to send. */
function countableModel({ providerId, modelId }: AgentStatus) {
  if (!providerId) return null;
  const known = CHAT_MODELS[providerId === CHATGPT_PLAN ? "openai" : providerId].find(({ id }) => id === modelId);
  return { provider: providerId, model: known?.id ?? "other" };
}

export class AgentService {
  private readonly activeRequests = new Map<string, AbortController>();
  private readonly chatProvider: AgentServiceDeps["chatProvider"];
  private readonly credits: AgentServiceDeps["credits"];
  private readonly getMusicProviders: AgentServiceDeps["getMusicProviders"];
  private readonly onSpend: AgentServiceDeps["onSpend"];
  private readonly count: AgentServiceDeps["count"];
  private readonly runStreamText: StreamTextFn;

  constructor(deps: AgentServiceDeps) {
    this.chatProvider = deps.chatProvider;
    this.credits = deps.credits;
    this.getMusicProviders = deps.getMusicProviders;
    this.onSpend = deps.onSpend;
    this.count = deps.count;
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
    const countAnswer = this.answerCounter();

    let worked = true;
    let usedTool = false;
    try {
      controller.signal.throwIfAborted();
      for await (const chunk of await answerer.answer(request, controller.signal)) {
        if (controller.signal.aborted) break;
        // Composer's server sends a failure as a part of the answer.
        if (chunk.type === "error") worked = false;
        if (chunk.type === "tool-input-available" || chunk.type === "tool-input-error") usedTool = true;
        sender.send({ requestId: request.requestId, type: "chunk", chunk });
      }
      sender.send({ requestId: request.requestId, type: "done" });
      // After a tool the chat goes back to the model, and only the end of that counts.
      if (!controller.signal.aborted && !(worked && usedTool)) countAnswer?.(worked);
    } catch (error) {
      if (controller.signal.aborted) {
        sender.send({ requestId: request.requestId, type: "done" });
        return;
      }
      sender.send({ requestId: request.requestId, type: "error", ...reportFailure(error, answerer) });
      countAnswer?.(false);
    } finally {
      this.activeRequests.delete(request.requestId);
    }
  }

  /** Remembers the model that answers, since another can be picked meanwhile. */
  private answerCounter(): ((worked: boolean) => void) | undefined {
    const { count } = this;
    if (!count) return undefined;
    const model = this.chatProvider.getStatus().then(countableModel);
    // Handled below, but an answer can take longer than this takes to fail.
    model.catch(() => undefined);
    return (worked) => {
      model
        .then((counted) => counted && count("chat answered", { ...counted, worked }))
        .catch((error: unknown) => console.error("An answer could not be counted:", error));
    };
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
