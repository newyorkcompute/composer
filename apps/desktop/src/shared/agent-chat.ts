import type { UIMessage, UIMessageChunk } from "ai";
import { z } from "zod";

import {
  barRangeSchema,
  boundedIdSchema,
  boundedNameSchema,
  boundedPromptSchema,
  boundedSectionNameSchema,
  MAX_CONTEXT_REFS,
} from "./agent-bounds";
import {
  composerProjectContextSchema,
  type ComposerProjectContext,
} from "./project-context-schema";
import type { ChatEffort, ChatModelOption, ChatProviderId } from "./chat-provider";
import { MAX_CLIP_TAKES } from "@composer/song/clip-take-assets";
import { MAX_LYRICS_LENGTH } from "@composer/song/music-generation-provenance";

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

const optionalScopeBarRangeSchema = barRangeSchema.optional();

const barRangeRefSchema = z
  .object({
    kind: z.literal("barRange"),
    startBar: z.number().int().min(0),
    endBar: z.number().int().min(1),
    startBeat: z.number().finite().min(0).optional(),
    endBeat: z.number().finite().min(0).optional(),
    sectionNames: z.array(boundedSectionNameSchema).max(4).optional(),
  })
  .strict()
  .refine((value) => value.endBar > value.startBar, {
    message: "endBar must exceed startBar",
  })
  .refine(
    (value) =>
      value.startBeat == null ||
      value.endBeat == null ||
      value.endBeat >= value.startBeat,
    { message: "endBeat must be >= startBeat" },
  );

const trackRefSchema = z
  .object({
    kind: z.literal("track"),
    trackId: boundedIdSchema,
    name: boundedNameSchema,
    trackKind: z.enum(["midi", "audio"]),
    scopeBarRange: optionalScopeBarRangeSchema,
  })
  .strict();

const sectionRefSchema = z
  .object({
    kind: z.literal("section"),
    sectionId: boundedIdSchema,
    name: boundedSectionNameSchema,
    startBar: z.number().int().min(0),
    endBar: z.number().int().min(1),
  })
  .strict()
  .refine((value) => value.endBar > value.startBar, {
    message: "endBar must exceed startBar",
  });

const audioClipRefSchema = z
  .object({
    kind: z.literal("audioClip"),
    clipId: boundedIdSchema,
    trackId: boundedIdSchema,
    trackName: boundedNameSchema,
    name: boundedNameSchema,
    clipStartBeat: z.number().finite().min(0),
    clipEndBeat: z.number().finite().min(0),
    scopeStartBeat: z.number().finite().min(0),
    scopeEndBeat: z.number().finite().min(0),
    scopeBarRange: optionalScopeBarRangeSchema,
    scopeHasOverlap: z.boolean().optional(),
    generationPrompt: boundedPromptSchema.optional(),
    lyrics: z.string().min(1).max(MAX_LYRICS_LENGTH).optional(),
    playingTake: z.number().int().positive().optional(),
    takeNumbers: z.array(z.number().int().positive()).max(MAX_CLIP_TAKES).optional(),
  })
  .strict()
  .refine((value) => value.clipEndBeat >= value.clipStartBeat, {
    message: "clipEndBeat must be >= clipStartBeat",
  })
  .refine((value) => value.scopeEndBeat >= value.scopeStartBeat, {
    message: "scopeEndBeat must be >= scopeStartBeat",
  });

const midiClipRefSchema = z
  .object({
    kind: z.literal("midiClip"),
    clipId: boundedIdSchema,
    trackId: boundedIdSchema,
    trackName: boundedNameSchema,
    name: boundedNameSchema,
    clipStartBeat: z.number().finite().min(0),
    clipEndBeat: z.number().finite().min(0),
    scopeStartBeat: z.number().finite().min(0),
    scopeEndBeat: z.number().finite().min(0),
    scopeBarRange: optionalScopeBarRangeSchema,
    scopeHasOverlap: z.boolean().optional(),
    noteCountInScope: z.number().int().min(0).optional(),
    selectedNoteCount: z.number().int().min(0).optional(),
  })
  .strict()
  .refine((value) => value.clipEndBeat >= value.clipStartBeat, {
    message: "clipEndBeat must be >= clipStartBeat",
  })
  .refine((value) => value.scopeEndBeat >= value.scopeStartBeat, {
    message: "scopeEndBeat must be >= scopeStartBeat",
  });

export const agentContextRefSchema = z.discriminatedUnion("kind", [
  trackRefSchema,
  sectionRefSchema,
  barRangeRefSchema,
  audioClipRefSchema,
  midiClipRefSchema,
]);

export type AgentContextRef = z.infer<typeof agentContextRefSchema>;

export const agentContextRefsSchema = z.array(agentContextRefSchema).max(MAX_CONTEXT_REFS);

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

export type AgentChunkEnvelope =
  | { requestId: string; type: "chunk"; chunk: UIMessageChunk }
  | { requestId: string; type: "done" }
  | { requestId: string; type: "error"; message: string };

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
  /** Whether the active provider has a key. */
  configured: boolean;
  providers: readonly ChatProviderStatus[];
}

const MAX_AGENT_MESSAGES = 200;
const TRIMMED_AT_ONCE = 50;

/**
 * The newest messages of a long chat, from a request of the user on. Older ones go many at
 * a time, because models only reuse what they have read while a chat starts the same way.
 */
export function newestAgentMessages<T extends { role: string }>(messages: readonly T[]): T[] {
  const excess = Math.max(0, messages.length - MAX_AGENT_MESSAGES);
  const kept = messages.slice(Math.ceil(excess / TRIMMED_AT_ONCE) * TRIMMED_AT_ONCE);
  return kept.slice(Math.max(0, kept.findIndex(({ role }) => role === "user")));
}

const agentStreamRequestSchema = z
  .object({
    requestId: boundedIdSchema,
    chatId: boundedIdSchema,
    messages: z.array(z.unknown()).min(1).max(MAX_AGENT_MESSAGES),
    context: composerProjectContextSchema,
    contextRefs: agentContextRefsSchema.optional(),
  })
  .strict();

/**
 * Strict validation for agent stream requests crossing IPC.
 * Message parts are validated downstream by `convertToModelMessages`.
 */
export function parseAgentStreamRequest(input: unknown): AgentStreamRequest {
  const parsed = agentStreamRequestSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error("Invalid agent request.");
  }
  return parsed.data as AgentStreamRequest;
}
