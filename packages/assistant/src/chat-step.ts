import {
  convertToModelMessages,
  jsonSchema,
  tool,
  type FlexibleSchema,
  type JSONSchema7,
  type ModelMessage,
  type ToolSet,
  type UIMessage,
} from "ai";
import { z } from "zod";

import { isRecordedKitId } from "@composer/song/instrument-ids";
import type { MusicProviderStatus } from "@composer/ai-music/music-provider";

import { AGENT_TOOL_DEFINITIONS, PLUGIN_WITH_PRESETS, type AgentToolCallName } from "./agent-tools";
import type { ChatModelOptions } from "./chat-model-options";
import { messagePictures } from "./chat-pictures";
import type { AgentStreamRequest } from "./chat-request";
import { formatProjectContext } from "./format-project-context";
import { buildAgentSystemPrompt } from "./system-prompt";

type CachePoint = ChatModelOptions["cachePoint"];
type HoldBackTool = ChatModelOptions["holdBackTool"];

export type ChatStepRequest = Pick<AgentStreamRequest, "messages" | "context" | "contextRefs">;

const MIDI_REQUEST =
  /(?<!\b(?:no|not|without|instead of|don['’]t (?:want|use|make)) )\bmidi\b|\b(?:notes?|editable|i can edit)\b/i;
/** "Don't upload my song": a part that fits it is then written as notes. */
const NO_UPLOAD =
  /\b(?:no|not|never|without|don['’]?t)\b[^.!?]*\b(?:upload|send[^.!?]*\b(?:google|lyria|elevenlabs))/i;
const MIDI_OFFER = /\bmidi\b[^.!?]*\?/i;
const ACCEPTANCE =
  /^\W*(?:yes|yeah|yep|sure|ok|okay|please|go ahead|go for it|do it|do that|sounds good)\b/i;

/** Of no use to someone without plugins. */
const PLUGIN_TOOLS: ReadonlySet<string> = new Set<AgentToolCallName>(["getPluginSettings", "setPluginSettings"]);
const PRESET_TOOLS: ReadonlySet<string> = new Set<AgentToolCallName>(["searchSerumPresets", "loadSerumPreset"]);

/** Long ones, so only a chat that can use them pays for them. */
const BUILT_EFFECT_TOOLS: ReadonlySet<string> = new Set<AgentToolCallName>(["getBuiltEffect", "changeBuiltEffect"]);

/** People leave out the version: "Serum2" is also "serum" and "Serum 2", and "Surge XT" is "Surge". */
function pluginRequest(plugins: readonly string[]): RegExp {
  const names = plugins.map((plugin) =>
    plugin
      .replace(/(?<=\p{L})(?:\s+\p{L}{1,2}|[\s\d.]+)+$/u, "")
      .replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")
      .replace(/\s+/g, "\\s*"),
  );
  return new RegExp(`(?<![\\p{L}\\d])(?:vst3?|plug-?ins?|${names.join("|")})(?!\\p{L})`, "iu");
}

function messageText(message: UIMessage | undefined): string {
  return (message?.parts ?? [])
    .map((part) => (part.type === "text" ? part.text : ""))
    .join(" ");
}

/**
 * Whether the music service turned down a layer in the answer being written, such as Google's
 * copyright filter. Only this answer counts, so that the next request becomes audio again.
 */
function hasFailedLayer(answer: UIMessage | undefined): boolean {
  return (answer?.parts ?? []).some(
    (part) =>
      part.type === "tool-addLayer" &&
      "output" in part &&
      (part.output as { status?: unknown } | undefined)?.status === "music-provider-error",
  );
}

/**
 * Whether MIDI has come up: the user asked for it or for one of their plugins, said yes to an
 * offer of it, sent a picture, which can be sheet music, has a MIDI track selected, or can't have
 * a layer that hears the song. Told only in words, the model still answers "add drums" with MIDI.
 */
function isMidiWanted({ messages, context }: ChatStepRequest): boolean {
  const asksForPlugin = context.plugins && pluginRequest(context.plugins);
  return (
    messages.some((message, index) => {
      if (message.role !== "user") return false;
      const text = messageText(message);
      return (
        messagePictures(message).length > 0 ||
        MIDI_REQUEST.test(text) ||
        asksForPlugin?.test(text) ||
        NO_UPLOAD.test(text) ||
        (ACCEPTANCE.test(text) && MIDI_OFFER.test(messageText(messages[index - 1])))
      );
    }) ||
    hasFailedLayer(messages.at(-1)) ||
    // Not `contextRefs`: only the first step of a turn has those.
    context.tracks.some(
      ({ id, kind }) => kind === "midi" && context.selectedTrackIds.includes(id),
    )
  );
}

const MIDI_TOOL = "writeMidi" satisfies AgentToolCallName;

/** What an app from before the recorded drum kits understands. It talks to the same server as newer ones. */
function withoutRecordedKits(schema: z.ZodType): FlexibleSchema<unknown> {
  return jsonSchema(
    z.toJSONSchema(schema, {
      target: "draft-7",
      io: "input",
      override: ({ jsonSchema: part }) => {
        part.enum = part.enum?.filter((value) => typeof value !== "string" || !isRecordedKitId(value));
        if (!part.enum) delete part.enum;
      },
    }) as JSONSchema7,
    {
      validate: (value) => {
        const { success, data, error } = schema.safeParse(value);
        return success ? { success, value: data } : { success, error };
      },
    },
  );
}

function buildAgentTools(request: ChatStepRequest, withMidi: boolean, holdBackTool: HoldBackTool): ToolSet {
  const hasPlugins = request.context.plugins || request.context.effectPlugins;
  const hasBuiltEffects =
    request.context.hasBuiltEffects ||
    // The snapshot is from before this answer, which may just have built one.
    request.messages.some(({ parts }) => parts.some(({ type }) => type === "tool-buildEffect"));
  const tools: ToolSet = {};
  for (const [name, definition] of Object.entries(AGENT_TOOL_DEFINITIONS)) {
    const isMidiTool = name === MIDI_TOOL;
    if (isMidiTool && !withMidi && !holdBackTool) continue;
    if (PLUGIN_TOOLS.has(name) && !hasPlugins) continue;
    if (BUILT_EFFECT_TOOLS.has(name) && !hasBuiltEffects) continue;
    if (PRESET_TOOLS.has(name) && !request.context.plugins?.includes(PLUGIN_WITH_PRESETS)) continue;
    // No `execute`: every tool runs client-side in the renderer.
    tools[name] = tool({
      description: definition.description,
      inputSchema: request.context.hasRecordedKits
        ? (definition.inputSchema as FlexibleSchema<unknown>)
        : withoutRecordedKits(definition.inputSchema),
      // OpenAI otherwise makes every optional input required, and the model fills
      // the ones it does not need with junk such as ".".
      strict: false,
      // Claude doesn't see it until `offerMidi` adds it.
      ...(isMidiTool && holdBackTool === "add-later" && { providerOptions: { anthropic: { deferLoading: true } } }),
    });
  }
  return tools;
}

/**
 * Leaves out what a stopped answer can end on: thinking, once a half-written tool call is gone, and text
 * without a word in it, which Claude's documentation says it refuses. One refused message would break the
 * whole chat, because each request has all of it. Claude and GPT took such thinking when tried through our
 * server on 2026-12-31.
 */
function withoutLooseEnds(messages: ModelMessage[]): ModelMessage[] {
  return messages.flatMap((message) => {
    if (message.role !== "assistant" || typeof message.content === "string") return [message];
    // Gemini can sign a part that has no text.
    const said = message.content.filter(
      (part) => part.type !== "text" || part.text.trim() !== "" || part.providerOptions?.google,
    );
    const content = said.slice(0, said.findLastIndex(({ type }) => type !== "reasoning") + 1);
    return content.length > 0 ? [{ ...message, content }] : [];
  });
}

/**
 * Puts the project after the conversation. Services charge far less for text they
 * have already read, up to the first difference, and most steps change the project.
 * It also has to follow the tool results it reflects: a model that reads "107 BPM"
 * before its own change to 107 can make the change again.
 */
function withProjectSnapshot(
  messages: ModelMessage[],
  snapshot: string,
  cachePoint: CachePoint,
): ModelMessage[] {
  const canMark = ({ role }: ModelMessage) => role === "user" || role === "tool";
  const latest = messages.findLastIndex(canMark);
  // The one before it ends what the previous request stored.
  const previous = messages.slice(0, Math.max(latest, 0)).findLastIndex(canMark);
  return [
    ...messages.map((message, index) =>
      index === latest || index === previous ? withCachePoint(message, cachePoint) : message,
    ),
    {
      role: "user",
      content: `<project_snapshot>\n${snapshot}\n</project_snapshot>`,
    },
  ];
}

/** Marks the end of a message. OpenAI reads the mark only from the part itself. */
function withCachePoint(
  message: ModelMessage,
  cachePoint: CachePoint,
): ModelMessage {
  if (!cachePoint) return message;
  const mark = <Part extends object>(parts: Part[]) =>
    parts.map((part, index) =>
      index === parts.length - 1 ? { ...part, providerOptions: cachePoint } : part,
    );
  if (message.role === "tool") return { ...message, content: mark(message.content) };
  if (message.role !== "user") return message;
  const { content } = message;
  return {
    ...message,
    content: mark(typeof content === "string" ? [{ type: "text", text: content }] : content),
  };
}

/**
 * Has OpenAI read a picture in enough detail for small notes, but no more. By default it takes
 * up to 36,000 tokens for one.
 */
function withPictureDetail(message: ModelMessage): ModelMessage {
  if (message.role !== "user" || typeof message.content === "string") return message;
  return {
    ...message,
    content: message.content.map((part) => {
      if (part.type !== "file") return part;
      const { providerOptions } = part;
      const openai = { ...providerOptions?.openai, imageDetail: "high" };
      return { ...part, providerOptions: { ...providerOptions, openai } };
    }),
  };
}

const withAllowedTools = (
  providerOptions: ChatModelOptions["providerOptions"],
  toolNames: string[],
): ChatModelOptions["providerOptions"] => ({
  ...providerOptions,
  openai: { ...providerOptions?.openai, allowedTools: { toolNames } },
});

/** Lets Claude use the MIDI tool in this step. It comes last, so that everything before it stays the same. */
const offerMidi: ModelMessage = {
  role: "system",
  content: "",
  providerOptions: { anthropic: { toolChanges: [{ type: "tool_addition", toolName: MIDI_TOOL }] } },
};

/** What one step sends to the model: the settings, the instructions, the tools, and the chat with the project. */
export async function buildChatStep(
  request: ChatStepRequest,
  { cachePoint, instructionsCachePoint = cachePoint, holdBackTool, providerOptions }: ChatModelOptions,
  musicProviders?: MusicProviderStatus,
) {
  const withMidi = isMidiWanted(request);
  const addsMidi = withMidi && holdBackTool === "add-later";
  const tools = buildAgentTools(request, withMidi, holdBackTool);
  // A saved chat could hold one, and `allowSystemInMessages` is only for ours.
  const chat = request.messages.filter(({ role }) => role !== "system");
  const messages = withProjectSnapshot(
    withoutLooseEnds(await convertToModelMessages(chat, { ignoreIncompleteToolCalls: true })),
    formatProjectContext(request.context, request.contextRefs),
    cachePoint,
  ).map(withPictureDetail);
  return {
    instructions: {
      role: "system" as const,
      content: buildAgentSystemPrompt(musicProviders),
      providerOptions: instructionsCachePoint,
    },
    messages: addsMidi ? [...messages, offerMidi] : messages,
    allowSystemInMessages: addsMidi,
    tools,
    providerOptions:
      holdBackTool === "allow-list" && !withMidi
        ? withAllowedTools(providerOptions, Object.keys(tools).filter((name) => name !== MIDI_TOOL))
        : providerOptions,
  };
}
