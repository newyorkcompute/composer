import type { ChatTransport, UIMessage, UIMessageChunk } from "ai";

import { withNewestPictures } from "@composer/assistant/chat-pictures";
import { newestAgentMessages, type AgentContextRef, type AgentStreamRequest } from "@composer/assistant/chat-request";
import { splitAtSummary } from "@composer/assistant/chat-summary";
import type { ComposerProjectContext } from "@composer/assistant/project-context-schema";
import type { AgentChunkEnvelope } from "../../../shared/agent-chat";

/** No answer came, or only part of one. The same request can work later. */
export class ChatConnectionError extends Error {
  readonly name = "ChatConnectionError";
}

/** Composer's server won't answer until someone changes something on their account page. */
export class ChatPaymentError extends Error {
  readonly name = "ChatPaymentError";
}

/** A reply stopped at a limit with its work so far intact, and someone should say whether it goes on. */
export class ChatPausedError extends Error {
  readonly name = "ChatPausedError";
}

function toChatError({ message, isConnectionLost, needsAccountPage }: Extract<AgentChunkEnvelope, { type: "error" }>): Error {
  if (isConnectionLost) return new ChatConnectionError(message);
  return needsAccountPage ? new ChatPaymentError(message) : new Error(message);
}

/** After this long offline without a word, a reply won't go on by itself. */
const OFFLINE_SILENCE_MS = 10_000;

/**
 * A lost network often leaves a connection open but silent, for minutes. Calls `onLost` once a reply
 * stays silent after the computer went offline. Only a word heard back online shows that it lives.
 */
function watchForLostNetwork(onLost: () => void) {
  let timer: number | undefined;
  const listen = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(onLost, OFFLINE_SILENCE_MS);
  };
  window.addEventListener("offline", listen);
  return {
    heard: () => {
      if (timer === undefined) return;
      // What was already on its way can still arrive while offline.
      if (!navigator.onLine) return listen();
      window.clearTimeout(timer);
      timer = undefined;
    },
    stop: () => {
      window.clearTimeout(timer);
      window.removeEventListener("offline", listen);
    },
  };
}

/** Per-send options passed through `sendMessage(..., { body })`. */
export interface AgentSendBody {
  /** Empty when the message was written with nothing selected, whatever is selected now. */
  contextRefs?: AgentContextRef[];
}

export interface IpcChatTransportOptions {
  /** Rebuilt each turn so the model always sees fresh project state. */
  getContext(): ComposerProjectContext;
  /** Messages from someone else, which the model must not take for the user's. */
  isOutside?(messageId: string): boolean;
  /** Where the current chat starts. What came before it stays with the user. */
  getChatStart?(messages: readonly UIMessage[]): number;
  /** Called when a step of a reply is complete. */
  onStepDone?(): void;
}

/**
 * AI SDK ChatTransport that bridges `useChat` to the main-process agent
 * over Electron IPC instead of HTTP. The main process streams UI message
 * chunks back over a broadcast channel keyed by request id.
 */
export class IpcChatTransport implements ChatTransport<UIMessage> {
  /** The last request, if its connection was lost. */
  private lost: { requestId: string; asked: string } | null = null;

  constructor(private readonly options: IpcChatTransportOptions) {}

  sendMessages(
    options: Parameters<ChatTransport<UIMessage>["sendMessages"]>[0],
  ): Promise<ReadableStream<UIMessageChunk>> {
    const { chatId, abortSignal, body } = options;
    const messages = options.messages
      .slice(this.options.getChatStart?.(options.messages))
      .filter(({ id }) => !this.options.isOutside?.(id));
    const sendBody = (body ?? {}) as AgentSendBody;
    // Composer's server answers the same request again without charging twice.
    const asked = JSON.stringify([chatId, messages, sendBody.contextRefs]);
    const requestId = this.lost?.asked === asked ? this.lost.requestId : crypto.randomUUID();
    this.lost = null;
    const connectionLost = (error: Error) => {
      if (error instanceof ChatConnectionError) this.lost = { requestId, asked };
      return error;
    };

    const request: AgentStreamRequest = {
      requestId,
      chatId,
      messages: withNewestPictures(newestAgentMessages(splitAtSummary(messages).messages)),
      context: this.options.getContext(),
      ...(sendBody.contextRefs && { contextRefs: sendBody.contextRefs }),
    };

    let unsubscribe: (() => void) | null = null;
    let network: ReturnType<typeof watchForLostNetwork> | null = null;
    let settled = false;
    const { onStepDone } = this.options;

    const finish = () => {
      settled = true;
      network?.stop();
      unsubscribe?.();
      unsubscribe = null;
    };

    const stream = new ReadableStream<UIMessageChunk>({
      start(controller) {
        network = watchForLostNetwork(() => {
          finish();
          void window.composer.agent.abort(requestId);
          controller.error(connectionLost(new ChatConnectionError("The connection was lost before the reply was finished.")));
        });
        unsubscribe = window.composer.agent.onChunk((envelope) => {
          if (settled || envelope.requestId !== requestId) return;
          if (envelope.type === "chunk") {
            network?.heard();
            if (envelope.chunk.type === "finish-step") onStepDone?.();
            controller.enqueue(envelope.chunk);
            return;
          }
          if (envelope.type === "done") {
            finish();
            controller.close();
            return;
          }
          finish();
          controller.error(connectionLost(toChatError(envelope)));
        });

        window.composer.agent.stream(request).catch((error: unknown) => {
          if (settled) return;
          finish();
          controller.error(
            error instanceof Error ? error : new Error("Agent request failed."),
          );
        });

        abortSignal?.addEventListener("abort", () => {
          if (settled) return;
          finish();
          void window.composer.agent.abort(requestId);
          controller.close();
        });
      },
      cancel() {
        if (!settled) {
          finish();
          void window.composer.agent.abort(requestId);
        }
      },
    });

    return Promise.resolve(stream);
  }

  reconnectToStream(): Promise<ReadableStream<UIMessageChunk> | null> {
    return Promise.resolve(null);
  }
}
