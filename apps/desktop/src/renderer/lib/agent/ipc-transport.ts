import type { ChatTransport, UIMessage, UIMessageChunk } from "ai";

import { withNewestPictures } from "@composer/assistant/chat-pictures";
import { newestAgentMessages, type AgentContextRef, type AgentStreamRequest } from "@composer/assistant/chat-request";
import type { ComposerProjectContext } from "@composer/assistant/project-context-schema";

/** No answer came, or only part of one. The same request can work later. */
export class ChatConnectionError extends Error {
  readonly name = "ChatConnectionError";
}

/** These come before the service has said anything. */
const OPENING_CHUNKS: ReadonlySet<UIMessageChunk["type"]> = new Set(["start", "start-step"]);

/** After this long offline without a word, a reply won't go on by itself. */
const OFFLINE_SILENCE_MS = 10_000;

/**
 * A lost network often leaves a connection open but silent, for minutes. Calls `onLost` once a reply
 * stays silent after the computer went offline. Even back online, that connection may be dead.
 */
function watchForLostNetwork(onLost: () => void) {
  let timer: number | undefined;
  const heard = () => {
    window.clearTimeout(timer);
    timer = undefined;
  };
  const wentOffline = () => {
    timer ??= window.setTimeout(onLost, OFFLINE_SILENCE_MS);
  };
  window.addEventListener("offline", wentOffline);
  return {
    heard,
    stop: () => {
      heard();
      window.removeEventListener("offline", wentOffline);
    },
  };
}

/** Per-send options passed through `sendMessage(..., { body })`. */
export interface AgentSendBody {
  contextRefs?: AgentContextRef[];
}

export interface IpcChatTransportOptions {
  /** Rebuilt each turn so the model always sees fresh project state. */
  getContext(): ComposerProjectContext;
  /** Called with each piece of an answer. */
  onAnswer?(): void;
}

/**
 * AI SDK ChatTransport that bridges `useChat` to the main-process agent
 * over Electron IPC instead of HTTP. The main process streams UI message
 * chunks back over a broadcast channel keyed by request id.
 */
export class IpcChatTransport implements ChatTransport<UIMessage> {
  constructor(private readonly options: IpcChatTransportOptions) {}

  sendMessages(
    options: Parameters<ChatTransport<UIMessage>["sendMessages"]>[0],
  ): Promise<ReadableStream<UIMessageChunk>> {
    const { chatId, messages, abortSignal, body } = options;
    const requestId = crypto.randomUUID();
    const sendBody = (body ?? {}) as AgentSendBody;

    const request: AgentStreamRequest = {
      requestId,
      chatId,
      messages: withNewestPictures(newestAgentMessages(messages)),
      context: this.options.getContext(),
      ...(sendBody.contextRefs && sendBody.contextRefs.length > 0
        ? { contextRefs: sendBody.contextRefs }
        : {}),
    };

    let unsubscribe: (() => void) | null = null;
    let network: ReturnType<typeof watchForLostNetwork> | null = null;
    let settled = false;
    const { onAnswer } = this.options;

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
          controller.error(new ChatConnectionError("The connection was lost before the reply was finished."));
        });
        unsubscribe = window.composer.agent.onChunk((envelope) => {
          if (settled || envelope.requestId !== requestId) return;
          if (envelope.type === "chunk") {
            network?.heard();
            if (!OPENING_CHUNKS.has(envelope.chunk.type)) onAnswer?.();
            controller.enqueue(envelope.chunk);
            return;
          }
          if (envelope.type === "done") {
            finish();
            controller.close();
            return;
          }
          finish();
          const { message, isConnectionLost } = envelope;
          controller.error(isConnectionLost ? new ChatConnectionError(message) : new Error(message));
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
