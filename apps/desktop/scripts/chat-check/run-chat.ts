import {
  APICallError,
  lastAssistantMessageIsCompleteWithToolCalls,
  readUIMessageStream,
  RetryError,
  streamText,
  toUIMessageStream,
  type LanguageModel,
  type LanguageModelUsage,
  type UIMessage,
} from "ai";

import type { ChatModelOptions } from "@composer/assistant/chat-model-options";
import { chatUsd } from "@composer/assistant/chat-prices";
import { buildChatStep } from "@composer/assistant/chat-step";
import { isPaidCall } from "@composer/desktop/shared/paid-calls";
import {
  createInitialStore,
  DEFAULT_AUDIO_CLIP_FIELDS,
  projectReducer,
  type BarRange,
  type Project,
  type StoreAction,
} from "@composer/song";
import { EMPTY_PROJECT } from "@composer/song/empty";
import { createClipId, createEmptyAudioTrack, resolveProject } from "@composer/song/helpers";
import { buildChatContextRefs } from "@/lib/agent/chat-context-refs";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { executeChatTool } from "@/lib/agent/chat-tools";
import { buildCompactProjectContext } from "@/lib/agent/context";

import type { Budget } from "./budget";
import type { ChatRequestCase, Outcome, ToolCall } from "./requests";
import { SONG } from "./song";

const MAX_STEPS = 8;
const MAX_OUTPUT_TOKENS = 6000;
/** Real requests have more letters to a token, so this counts too many. */
const CHARS_PER_TOKEN = 3;

export interface ModelToCheck {
  id: string;
  model: LanguageModel;
  options: ChatModelOptions;
}

export interface Step {
  turn: number;
  usage: LanguageModelUsage;
}

/** Filled in on the way, so that it also shows how far a request got that failed. */
export interface Report {
  steps: Step[];
  log: string[];
}

/** These need the song's real audio, or cost money of their own. */
const NEEDS_AUDIO = new Set(["analyzeAudio", "understandSample", "listenToAudio", "separateAudioStems", "turnIntoNotes"]);

/** A company charges nothing for a request that it turns down, such as one over its rate limit. */
function wasTurnedDown(failure: unknown) {
  const error = RetryError.isInstance(failure) ? failure.lastError : failure;
  return APICallError.isInstance(error) && error.statusCode !== undefined && error.statusCode >= 400 && error.statusCode < 500;
}

/** Puts an empty clip where the new music would be, so that the model finds it in the song. */
function pretendToCompose({ input }: ToolCall, deps: ChatToolDeps) {
  // With a reference, `barRange` is what the service listens to.
  const { startBar, endBar } = ((input.outputBarRange ?? input.barRange) as BarRange | undefined) ?? {
    startBar: 0,
    endBar: deps.getStore().committed.lengthBars,
  };
  const name = String(input.part ?? input.name ?? "New part");
  const track = createEmptyAudioTrack(name);
  const clip = {
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    id: createClipId(),
    trackId: track.id,
    name,
    startBeat: startBar * 4,
    durationBeats: (endBar - startBar) * 4,
    assetPath: "assets/new.wav",
    locked: false,
  };
  deps.dispatch({ type: "ADD_AUDIO_TRACK", track: { ...track, clips: [clip] } });
  return { status: "audio-generated", targetTrack: name, clipId: clip.id, note: "The audio is on the timeline, with Undo." };
}

async function runTool(call: ToolCall, deps: ChatToolDeps): Promise<Record<string, unknown>> {
  if (NEEDS_AUDIO.has(call.name)) return { ok: false, error: "This song's audio can't be read right now." };
  if (isPaidCall(call.name, call.input)) return pretendToCompose(call, deps);
  return executeChatTool(call.name, call.input, deps);
}

/** Has a real model answer a request, with the app's own instructions, tools and project snapshot. */
export async function runChat(
  { id: modelId, model, options }: ModelToCheck,
  { turns }: Pick<ChatRequestCase, "turns">,
  budget: Budget,
  { steps, log }: Report,
  start: Project = SONG,
): Promise<Outcome> {
  let store = createInitialStore(start);
  const deps: ChatToolDeps = {
    getStore: () => store,
    dispatch: (action: StoreAction) => {
      store = projectReducer(store, action);
    },
    getProjectGeneration: () => 0,
    getUserTurn: () => 1,
  };
  const messages: UIMessage[] = [];
  let before: Project = start;
  let calls: ToolCall[] = [];

  for (const [turn, { text, trackId, clipId, bars = null, playheadBar = 0 }] of turns.entries()) {
    before = resolveProject(store);
    calls = [];
    const selection = {
      ...EMPTY_PROJECT.selection,
      trackIds: trackId ? [trackId] : [],
      clipIds: clipId ? [clipId] : [],
      barRange: bars,
    };
    deps.dispatch({ type: "SET_SELECTION", selection });
    messages.push({ id: `user-${turn}`, role: "user", parts: [{ type: "text", text }] });
    log.push(`> ${text}`);
    let reply: UIMessage | undefined;
    for (let step = 0; ; step += 1) {
      if (step === MAX_STEPS) throw new Error(`No answer after ${MAX_STEPS} steps.`);
      const song = resolveProject(store);
      const request = await buildChatStep(
        {
          messages: structuredClone(reply ? [...messages, reply] : messages),
          context: buildCompactProjectContext(song, { playheadBeat: playheadBar * 4 }),
          contextRefs: buildChatContextRefs(song),
        },
        options,
        { activeProviderId: "lyria", configuredProviderIds: ["lyria"] },
      );
      const inputTokens = JSON.stringify(request).length / CHARS_PER_TOKEN;
      const most = chatUsd(modelId, {
        inputTokens,
        outputTokens: MAX_OUTPUT_TOKENS,
        inputTokenDetails: { noCacheTokens: 0, cacheReadTokens: 0, cacheWriteTokens: inputTokens },
        raw: { cache_creation: { ephemeral_1h_input_tokens: inputTokens } },
      });
      if (most === null) throw new Error(`${modelId} has no known price.`);
      let failure: unknown;
      await budget.spend(most, async () => {
        const result = streamText({
          model,
          ...request,
          maxRetries: 5,
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          onError: ({ error }) => {
            failure = error;
          },
        });
        const stream = toUIMessageStream({ stream: result.stream, sendReasoning: true });
        for await (const message of readUIMessageStream({ message: structuredClone(reply), stream })) reply = message;
        if (failure) return wasTurnedDown(failure) ? 0 : most;
        const usage = await result.usage;
        steps.push({ turn, usage });
        return chatUsd(modelId, usage) ?? most;
      });
      if (failure) throw failure;
      const open = reply!.parts.filter((part) => "toolCallId" in part && part.state === "input-available");
      for (const part of open as { type: string; state: string; input: Record<string, unknown>; output?: unknown }[]) {
        const call = { name: part.type.replace("tool-", ""), input: part.input };
        calls.push(call);
        part.output = await runTool(call, deps);
        part.state = "output-available";
        const { error } = part.output as { error?: string };
        log.push(`  ${call.name} ${JSON.stringify(call.input)}${error ? `\n    refused: ${error}` : ""}`);
      }
      // A call with a wrong input has its error already, and the model gets to try again.
      if (!lastAssistantMessageIsCompleteWithToolCalls({ messages: [...messages, reply!] })) break;
    }
    messages.push(reply!);
    log.push(...reply!.parts.flatMap((part) => (part.type === "text" ? [`  ${part.text.trim()}`] : [])));
  }
  return { before, song: resolveProject(store), calls };
}
