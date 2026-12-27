import type { ChatTransport, UIMessage, UIMessageChunk } from "ai";

import { withNewestPictures } from "@composer/assistant/chat-pictures";
import { newestAgentMessages, type AgentContextRef, type AgentStreamRequest } from "@composer/assistant/chat-request";
import type { ComposerProjectContext } from "@composer/assistant/project-context-schema";

/** Per-send options passed through `sendMessage(..., { body })`. */
export interface AgentSendBody {
  contextRefs?: AgentContextRef[];
}

export interface IpcChatTransportOptions {
  /** Rebuilt each turn so the model always sees fresh project state. */
  getContext(): ComposerProjectContext;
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
    let settled = false;

    const finish = () => {
      settled = true;
      unsubscribe?.();
      unsubscribe = null;
    };

    const stream = new ReadableStream<UIMessageChunk>({
      start(controller) {
        unsubscribe = window.composer.agent.onChunk((envelope) => {
          if (settled || envelope.requestId !== requestId) return;
          if (envelope.type === "chunk") {
            controller.enqueue(envelope.chunk);
            return;
          }
          if (envelope.type === "done") {
            finish();
            controller.close();
            return;
          }
          finish();
          controller.error(new Error(envelope.message));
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
