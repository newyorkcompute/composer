import type { UIMessage, UIMessageChunk } from "ai";

import type { ComposerProjectContext } from "./composer-planner-schema";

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

export interface AgentStreamRequest {
  /** Correlates chunk events with the transport call that started the turn. */
  requestId: string;
  chatId: string;
  messages: UIMessage[];
  /** Compact project context rebuilt by the renderer each turn. */
  context: ComposerProjectContext;
  /** Optional user-attached context (tracks, sections, bar ranges, clips). */
  contextRefs?: AgentContextRef[];
}

export type AgentContextRef =
  | { kind: "track"; trackId: string; name: string; trackKind: "midi" | "audio" }
  | { kind: "section"; sectionId: string; name: string; startBar: number; endBar: number }
  | { kind: "barRange"; startBar: number; endBar: number }
  | {
      kind: "audioClip";
      clipId: string;
      trackId: string;
      name: string;
      /** Prompt used to generate the clip, when it has generation metadata. */
      generationPrompt?: string;
    }
  | { kind: "midiClip"; clipId: string; trackId: string; name: string };

export type AgentChunkEnvelope =
  | { requestId: string; type: "chunk"; chunk: UIMessageChunk }
  | { requestId: string; type: "done" }
  | { requestId: string; type: "error"; message: string };

export interface AgentStatus {
  configured: boolean;
}

const MAX_AGENT_MESSAGES = 200;

/**
 * Light structural validation for agent stream requests crossing IPC.
 * Message parts are validated downstream by `convertToModelMessages`.
 */
export function parseAgentStreamRequest(input: unknown): AgentStreamRequest {
  if (typeof input !== "object" || input === null) {
    throw new Error("Invalid agent request.");
  }
  const record = input as Record<string, unknown>;
  if (
    typeof record.requestId !== "string" ||
    record.requestId.length === 0 ||
    record.requestId.length > 128 ||
    typeof record.chatId !== "string" ||
    record.chatId.length === 0 ||
    !Array.isArray(record.messages) ||
    record.messages.length === 0 ||
    record.messages.length > MAX_AGENT_MESSAGES ||
    typeof record.context !== "object" ||
    record.context === null ||
    (record.contextRefs !== undefined && !Array.isArray(record.contextRefs))
  ) {
    throw new Error("Invalid agent request.");
  }
  return input as AgentStreamRequest;
}
