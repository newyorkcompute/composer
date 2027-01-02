import {
  generateText,
  isToolUIPart,
  streamText,
  toUIMessageStream,
  type LanguageModel,
  type TextStreamPart,
  type ToolSet,
  type UIMessage,
  type UIMessageChunk,
} from "ai";

import { CHAT_MODELS, type CreditChatProviderId } from "@composer/assistant/chat-models";
import type { AgentStreamRequest } from "@composer/assistant/chat-request";
import { chatUsd } from "@composer/assistant/chat-prices";
import { buildChatStep } from "@composer/assistant/chat-step";
import {
  replyMetadata,
  summarizeLongChat,
  withSummary,
  withSummaryChunk,
  type ChatSummaryPrompt,
} from "@composer/assistant/chat-summary";
import type { MusicProviderStatus } from "@composer/ai-music/music-provider";
import type { CloudClient } from "@composer/cloud/cloud-client";
import { isEarlyEnd, type AgentChunkEnvelope, type AgentStatus } from "@composer/desktop/shared/agent-chat";
import type { ReportSpend } from "@composer/desktop/shared/session-cost";

import { describeChatFailure, type ChatFailure, type ChatService } from "./chat-failure";
import type { ChatModel, ChatProviderService } from "./chat-provider-service";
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
      "No API key is configured for chat. Open Settings (Cmd/Ctrl+,) and add an OpenAI, Claude or Gemini API key, or connect your ChatGPT plan, to use Composer chat.",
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

const idOf = (model: LanguageModel) => (typeof model === "string" ? model : model.modelId);

/** A chat goes on without a summary that takes longer. */
const SUMMARY_TIMEOUT_MS = 60_000;

/** People can type in the name of a model of their own, which is not ours to send. */
function countableModel({ providerId, modelId }: AgentStatus) {
  if (!providerId) return null;
  const known = CHAT_MODELS[providerId].find(({ id }) => id === modelId);
  return { provider: providerId, model: known?.id ?? "other" };
}

const justUsedTool = ({ parts }: UIMessage) =>
  parts.slice(parts.findLastIndex(({ type }) => type === "step-start") + 1).some(isToolUIPart);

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

  /** For a window that has closed: nobody would see the answers, and they cost money. */
  abortAll(): void {
    for (const requestId of [...this.activeRequests.keys()]) this.abort(requestId);
  }

  /** Streams one agent turn, forwarding UI message chunks to the sender. */
  async stream(
    request: AgentStreamRequest,
    sender: AgentChunkSender,
  ): Promise<void> {
    const controller = new AbortController();
    this.activeRequests.set(request.requestId, controller);
    // After a lost connection the same request can run again, and then this one must stay silent.
    const isReplaced = () => (this.activeRequests.get(request.requestId) ?? controller) !== controller;
    try {
      await this.answer(request, controller.signal, {
        send: (envelope) => {
          if (!isReplaced()) sender.send(envelope);
        },
      });
    } finally {
      if (!isReplaced()) this.activeRequests.delete(request.requestId);
    }
  }

  private async answer(
    request: AgentStreamRequest,
    signal: AbortSignal,
    sender: AgentChunkSender,
  ): Promise<void> {
    const answerer = await this.findAnswerer();
    const countAnswer = this.answerCounter();
    let worked = true;
    let usedTool = false;
    // After its tools, a model may have nothing to add.
    let hasAnswer = request.messages.slice(-1).some(justUsedTool);
    try {
      for await (const chunk of await answerer.answer(request, signal)) {
        if (signal.aborted) break;
        // Composer's server sends a failure as a part of the answer.
        if (chunk.type === "error") worked = false;
        if (chunk.type === "text-delta" && chunk.delta.trim() !== "") hasAnswer = true;
        // After a tool the chat goes on anyway.
        if (chunk.type === "finish" && !usedTool && (isEarlyEnd(chunk.finishReason) || !hasAnswer)) worked = false;
        if (chunk.type === "tool-input-available" || chunk.type === "tool-input-error") usedTool = true;
        sender.send({ requestId: request.requestId, type: "chunk", chunk });
      }
      sender.send({ requestId: request.requestId, type: "done" });
      // After a tool the chat goes back to the model, and only the end of that counts.
      if (!signal.aborted && !(worked && usedTool)) countAnswer?.(worked);
    } catch (error) {
      if (signal.aborted) {
        sender.send({ requestId: request.requestId, type: "done" });
        return;
      }
      sender.send({ requestId: request.requestId, type: "error", ...reportFailure(error, answerer) });
      countAnswer?.(false);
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
    const server = await this.credits?.activeClient();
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
        if (!providerId || !modelId) throw new AgentNotConfiguredError();
        const musicProviders = await this.getMusicProviders?.();
        return server.streamChat(
          // While credits pay, the status has no other providers.
          { step, model: { providerId: providerId as CreditChatProviderId, modelId, effort }, musicProviders },
          signal,
        );
      },
    };
  }

  private providerAnswerer(chatModel: ChatModel): Answerer {
    const { model } = chatModel;
    const service: ChatService = { name: chatModel.providerName, redact: chatModel.redact };
    return {
      ...service,
      answer: async (request, signal) => {
        const summary = await summarizeLongChat(request, (prompt) => this.summarize(prompt, chatModel, service, signal));
        const step = { ...request, messages: withSummary(request.messages, summary) };
        const { stream } = this.runStreamText({
          model,
          ...(await buildChatStep(step, chatModel, await this.getMusicProviders?.())),
          abortSignal: signal,
          // The default logs the raw error. `reportFailure` logs it without the key.
          onError: () => undefined,
          onEnd: ({ usage }) => {
            if (!chatModel.isInPlan) this.onSpend?.({ kind: "chat", usd: chatUsd(idOf(model), usage) });
          },
        });
        return toUIMessageStream({
          stream: stream.pipeThrough(throwingErrors()),
          sendReasoning: true,
          messageMetadata: replyMetadata,
          onError: (error) => reportFailure(error, service).message,
        }).pipeThrough(withSummaryChunk(summary));
      },
    };
  }

  /** Null if that fails, because the chat can go on without it. */
  private async summarize(
    prompt: ChatSummaryPrompt,
    { summarizer, isInPlan }: ChatModel,
    service: ChatService,
    signal: AbortSignal,
  ): Promise<string | null> {
    try {
      const { text, finishReason, usage } = await generateText({
        ...prompt,
        ...summarizer,
        abortSignal: AbortSignal.any([signal, AbortSignal.timeout(SUMMARY_TIMEOUT_MS)]),
      });
      if (!isInPlan) this.onSpend?.({ kind: "chat", usd: chatUsd(idOf(summarizer.model), usage) });
      return finishReason === "stop" ? text : null;
    } catch (error) {
      if (!signal.aborted) console.error("A long chat could not be shortened:", describeChatFailure(error, service).message);
      return null;
    }
  }
}
