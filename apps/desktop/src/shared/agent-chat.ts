import type { ChatEffort, ChatModelOption, ChatProviderId } from "@composer/assistant/chat-models";
import type { FinishReason, UIMessageChunk } from "ai";

/**
 * Wire protocol for the unified Composer chat agent.
 *
 * The renderer owns the conversation (`useChat` + custom IPC transport) and
 * executes every tool against the project store. The main process is a
 * stateless streaming bridge: it receives the full UI message history each
 * turn, runs the model loop, and forwards AI SDK UI-message chunks back.
 */

export const AGENT_IPC_CHANNELS = {
  /** invoke: start streaming a turn; resolves when the stream ends. */
  agentStream: "agent:stream",
  /** invoke: abort an in-flight turn by request id. */
  agentAbort: "agent:abort",
  /** send (main → renderer): one UI message chunk envelope. */
  agentChunk: "agent:chunk",
  /** invoke: availability probe (is a model configured?). */
  agentStatus: "agent:status",
} as const;

export type EarlyEnd = Extract<FinishReason, "length" | "content-filter" | "error">;

/** Whether the model stopped before its answer was done. It doesn't count as an error, so nothing else says so. */
export const isEarlyEnd = (reason: FinishReason | undefined): reason is EarlyEnd =>
  reason === "length" || reason === "content-filter" || reason === "error";

export type AgentChunkEnvelope =
  | { requestId: string; type: "chunk"; chunk: UIMessageChunk }
  | { requestId: string; type: "done" }
  | {
      requestId: string;
      type: "error";
      message: string;
      /** No answer came, or only part of one, so the same request can work later. */
      isConnectionLost: boolean;
      /** Only the account page can help, such as when the credits are used up. */
      needsAccountPage?: boolean;
    };

export interface ChatProviderStatus {
  id: ChatProviderId;
  /** Whether it has a key. */
  configured: boolean;
  /** The first is the default. */
  models: readonly ChatModelOption[];
}

export interface AgentStatus {
  /** Null when the user has picked no model and has no key for one. */
  providerId: ChatProviderId | null;
  modelId: string | null;
  /** Null when the model may not take one. */
  effort: ChatEffort | null;
  /** Whether the active provider can answer. */
  configured: boolean;
  /** Composer credits pay for chat, so no provider needs a key. */
  paysWithCredits: boolean;
  providers: readonly ChatProviderStatus[];
}
