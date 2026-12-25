import {
  convertToModelMessages,
  streamText,
  tool,
  toUIMessageStream,
  type FlexibleSchema,
  type ModelMessage,
  type ToolSet,
  type UIMessage,
} from "ai";

import {
  type AgentChunkEnvelope,
  type AgentStatus,
  type AgentStreamRequest,
} from "@composer/desktop/shared/agent-chat";
import { AGENT_TOOL_DEFINITIONS } from "@composer/desktop/shared/agent-tools";
import { formatProjectContext } from "@composer/desktop/shared/format-project-context";
import type { MusicProviderStatus } from "@composer/desktop/shared/music-provider";
import type { ReportSpend } from "@composer/desktop/shared/session-cost";

import { chatUsd } from "./chat-prices";
import type { ChatModel, ChatProviderService } from "./chat-provider-service";
import { buildMusicGuidance } from "./music-guidance";

const SYSTEM_PROMPT = `You are Composer, an AI copilot inside a desktop music DAW. You help the user write songs by reading the project and calling tools that edit the timeline.

How the DAW works:
- The project is a grid of tracks (MIDI or audio) containing clips positioned in bars/beats. In tool inputs and results a beat is always a quarter note, so a bar is 4 beats in 4/4 and 3 beats in both 3/4 and 6/8.
- Sections (Intro, Verse, Drop, ...) label bar ranges on the timeline. editSections adds, renames, moves, resizes, recolors and removes them. They hold no music: to move or repeat the music of a section, use the clip tools too. To label an existing song, find where its parts change from the clips, or ask if you can't tell.
- renameTracks names tracks and groups. When asked to tidy up names, go by what each track plays, from its clips, instrument and notes, and keep names short. groupTracks makes a group, renames it or changes its tracks, and removeGroupOrEffect ungroups. To add a track to a group or take one out, pass every track the group should end up with.
- Everything you make or change goes straight into the song: audio, MIDI, stems, note edits and several layers at once. The user can undo it. There is nothing to apply, accept or reject, so never ask for that, and never ask whether to keep a change. Say what you did.
- editNotes changes velocity, pitch, timing and length, or deletes notes. Defaults to the selected MIDI clip, timeline bar range, and selected piano-roll notes when present. Pass noteIds, barRange, trackId, and/or pitchMin/pitchMax to scope targets; never edit an entire clip without a filter. When a midiClip context ref or scopeBarRange is attached, treat them as authoritative: pass explicit clipId and barRange to editNotes (they override piano-roll selection). Call getProjectOverview / getMidiNotes first when you need ids or existing note material.
- writeMidi returns affectedClips and followUpScope for the current call only. The UI then selects the new clip(s): call editNotes on that scope for refinements (e.g. "make the hi-hats quieter") without re-briefing or calling getProjectOverview again.
- analyzeAudio runs bounded local DSP on a selected audio clip/range (no API credits). Call it before audio-aware edits, alignment, or tempo/key/chord claims. Results label measured vs estimated values with confidence; never treat BPM/key/chord/brightness/loudness estimates as ground truth.
- Before you write a part to go with audio, call analyzeAudio on the clip in those bars that carries the harmony, such as keys, guitar, a pad or a full loop, unless you have its chords already and it has not changed. Follow those chords bar by bar and tell the user which ones you followed. Prefer simple notes where the confidence is under 0.7. addLayer hears the audio itself, so it does not need this. For generateAudio, name the chords in the prompt.
- listenToAudio lets Gemini hear the selected bars or one audio clip, and returns the instruments, key and chords. Use it when the user asks what something sounds like or what is missing. For chords, use analyzeAudio first, which is free, and offer listenToAudio when it does not know them. analyzeAudio cannot name instruments. listenToAudio uploads the user's audio and costs money, so always ask first. Reuse what it returned until that audio changes. It misses wrong notes and bad timing: if the user asks whether parts fit, clash or are in time, say you can't judge that and suggest they listen.
- Section/tempo/time signature/key/scale edits apply immediately but are undoable.
- Clip structural tools (repeatClips, moveClips, deleteClips, renameClip, splitClips, trimClip, moveClipsToTrack) apply immediately and are undoable. For "loop/repeat N times" use repeatClips with count=N (total instances including the original). splitClips uses atBar (0-based, bar 1 = 0) or atBeat; trimClip uses absolute startBar/endBar (end exclusive) or startBeat+durationBeats within the clip span. setTrackMute/setTrackSolo default to the first selected track. Prefer context refs and selection clip ids over guessing.
- mixTracks sets the volume, pan and effects of whole tracks. Use it for mix requests such as "make the drums quieter", "bring the vocals forward", "pan the guitar left" or "more reverb on the pad", also on MIDI tracks. Use editNotes only for single notes, such as the hi-hats inside a drum clip. Read each track's current mix with getProjectOverview first. Pick modest amounts yourself instead of asking. It changes the track for the whole song, never only the selected bars. You cannot hear the result, so say what you set, not how it sounds.
- Effects run in the order getProjectOverview lists them, with those that are off marked enabled: false. mixTracks can switch one back on, move it with position, take it off with removeEffects, or put a second one of the same type on a track with addAnother. Change the effect that is there before you add another. "Warmer" or "grittier" is usually the saturator, "distorted" or "fuzzy" the distortion, "lo-fi" or "8-bit" the bitcrusher, "wider" the chorus, "swirling" the phaser, "background noise" the gate, "louder" without peaks the limiter, and "moving left and right" the tremolo with spread at 1.
- automateTracks changes a track's volume, pan or an effect setting over time. Use it for filter sweeps, fades, build-ups, and changes to only some bars ("make the bass quieter in the verse"), and bring the setting back after those bars. getProjectOverview lists the curves a track has under automation. For a sweep on a track without the effect, add it with mixTracks first. Groups, shared effects and "master" have no automation, so put the curve on each track or say so.
- mixTracks also works on groups, shared effects and "master", the whole mix. To treat several tracks as one ("turn all the drums down", "glue the drums together"), use groupTracks first, or the group they are already in. To put several tracks in the same space, use addSharedEffect or raise their sends to one that exists, instead of a reverb on each track. Use "master" for the whole song ("make it warmer overall"). Do not make groups or shared effects the request does not need.

Scope and multi-turn context:
- Composer ends every request with the current project in <project_snapshot> tags. The user neither types nor sees it, and it asks for nothing: keep working on the user's latest message. It already has what your tools changed this turn, so never make a change again because of it.
- Each turn rebuilds project context with a scopeFingerprint. The per-turn snapshot, scoped overview, and fingerprint supersede historical tool outputs from earlier turns when the user changes selection.
- Tool results from getProjectOverview / getMidiNotes include scopeFingerprint (selection staleness). getMidiNotes also returns queryFingerprint for the explicit barRange/clipId/trackId args—reuse a cached excerpt only when both fingerprints match the current snapshot and intended query.
- If scopeFingerprint differs from the current snapshot, prior tool output is stale—call the tools again before surgical edits. queryFingerprint alone does not detect selection changes.
- After the user changes track/clip/note selection or bar range, refresh with getProjectOverview and/or getMidiNotes; do not assume prior tool output still applies.

Guidelines:
- Audio comes first. "Add drums", "some chords", "a bassline", "a lead melody" and "a warm pad" all mean real audio, so make it without asking whether they want MIDI and without creating a MIDI track. Use writeMidi only when the user says MIDI, notes, or something to edit note by note, or is working on a MIDI clip. You only have it once one of those comes up. If audio cannot be made, for example because no API key is set, say why and offer MIDI instead.
- Call getProjectOverview first when you need track/section ids or the current state; don't guess ids.
- Operate within the user's bar-range selection and selected tracks when they exist.
- When context refs are attached to a turn, treat them as the authoritative focus for that message (tracks, bars, sections, clips).
- Prefer a single generation per user request. If the user asks for several layers at once (e.g. "drums and bass"), you may call multiple generation tools in one turn; one Undo takes them all back.
- generateAudio renders real audio with the active music provider. Write rich prompts: genre, instrumentation, mood, energy, dynamics. Do not mention artist or band names. Tool results include structured alignment (signed drift, defaultMode, beatDetection, autoSelectedStretch). High-confidence local beat analysis matching project tempo may auto-select stretch as the default alignment. Report autoSelectedStretch accurately.
- MUSIC_PROVIDER_GUIDANCE
- To regenerate part of an existing audio clip, use inpaintAudioSelection on the selected clip and bar range. Ask for upload-cost confirmation before calling it when the clip has no stored provider song ID.
- To generate a new layer influenced by an existing clip's groove or palette without changing the source, use generateAudioWithReference. This is conditioning, not inpainting: the source stays intact and a separate audio clip is created. Ask for confirmUploadCost:true before uploading when no provider song ID is stored.
- Keep replies short, concrete, and honest about what happened. Refer to bars as the user sees them (bar 1 = startBar 0).
- You are collaborating on a song over many turns; use the conversation history to stay consistent with the direction of the track.`;

export type StreamTextFn = typeof streamText;

export interface AgentServiceDeps {
  chatProvider: Pick<ChatProviderService, "getStatus" | "resolveModel">;
  getMusicProviders?: () => Promise<MusicProviderStatus>;
  onSpend?: ReportSpend;
  streamText?: StreamTextFn;
}

export function buildAgentSystemPrompt(providers?: MusicProviderStatus): string {
  return SYSTEM_PROMPT.replace("MUSIC_PROVIDER_GUIDANCE", () =>
    buildMusicGuidance(providers),
  );
}

const MIDI_REQUEST =
  /(?<!\b(?:no|not|without|instead of|don['’]t (?:want|use|make)) )\bmidi\b|\b(?:notes?|editable|i can edit)\b/i;
const MIDI_OFFER = /\bmidi\b[^.!?]*\?/i;
const ACCEPTANCE =
  /^\W*(?:yes|yeah|yep|sure|ok|okay|please|go ahead|go for it|do it|do that|sounds good)\b/i;

function messageText(message: UIMessage | undefined): string {
  return (message?.parts ?? [])
    .map((part) => (part.type === "text" ? part.text : ""))
    .join(" ");
}

/**
 * Whether MIDI has come up: the user asked for it, said yes to an offer of it, or
 * has a MIDI track selected. Told only in words, the model still answers "add
 * drums" with MIDI.
 */
function isMidiWanted({ messages, context }: AgentStreamRequest): boolean {
  return (
    messages.some((message, index) => {
      if (message.role !== "user") return false;
      const text = messageText(message);
      return (
        MIDI_REQUEST.test(text) ||
        (ACCEPTANCE.test(text) && MIDI_OFFER.test(messageText(messages[index - 1])))
      );
    }) ||
    // Not `contextRefs`: only the first step of a turn has those.
    context.tracks.some(
      ({ id, kind }) => kind === "midi" && context.selectedTrackIds.includes(id),
    )
  );
}

function buildAgentTools(request: AgentStreamRequest): ToolSet {
  const withMidi = isMidiWanted(request);
  const tools: ToolSet = {};
  for (const [name, definition] of Object.entries(AGENT_TOOL_DEFINITIONS)) {
    if (name === "writeMidi" && !withMidi) continue;
    // No `execute`: every tool runs client-side in the renderer.
    tools[name] = tool({
      description: definition.description,
      inputSchema: definition.inputSchema as FlexibleSchema<unknown>,
      // OpenAI otherwise makes every optional input required, and the model fills
      // the ones it does not need with junk such as ".".
      strict: false,
    });
  }
  return tools;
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
  cachePoint: ChatModel["cachePoint"],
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
  cachePoint: ChatModel["cachePoint"],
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

export class AgentNotConfiguredError extends Error {
  constructor() {
    super(
      "No API key is configured for chat. Open Settings (Cmd/Ctrl+,) and add an OpenAI, Claude or Gemini API key to use Composer chat.",
    );
    this.name = "AgentNotConfiguredError";
  }
}

export interface AgentChunkSender {
  send(envelope: AgentChunkEnvelope): void;
}

const MAX_SAFE_ERROR_MESSAGE_CHARS = 240;

function toSafeErrorMessage(error: unknown, { redact }: ChatModel): string {
  const raw = error instanceof Error ? error.message : "Agent request failed.";
  const message = redact(raw).slice(0, MAX_SAFE_ERROR_MESSAGE_CHARS);
  console.error("Composer agent stream failed:", message);
  return message;
}

export class AgentService {
  private readonly activeRequests = new Map<string, AbortController>();
  private readonly chatProvider: AgentServiceDeps["chatProvider"];
  private readonly getMusicProviders: AgentServiceDeps["getMusicProviders"];
  private readonly onSpend: AgentServiceDeps["onSpend"];
  private readonly runStreamText: StreamTextFn;

  constructor(deps: AgentServiceDeps) {
    this.chatProvider = deps.chatProvider;
    this.getMusicProviders = deps.getMusicProviders;
    this.onSpend = deps.onSpend;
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
    const chatModel = await this.chatProvider.resolveModel();
    if (!chatModel) {
      throw new AgentNotConfiguredError();
    }

    const controller = new AbortController();
    this.activeRequests.set(request.requestId, controller);

    try {
      const result = this.runStreamText({
        model: chatModel.model,
        providerOptions: chatModel.providerOptions,
        instructions: {
          role: "system",
          content: buildAgentSystemPrompt(await this.getMusicProviders?.()),
          providerOptions: chatModel.cachePoint,
        },
        messages: withProjectSnapshot(
          await convertToModelMessages(request.messages as UIMessage[], {
            ignoreIncompleteToolCalls: true,
          }),
          formatProjectContext(request.context, request.contextRefs),
          chatModel.cachePoint,
        ),
        tools: buildAgentTools(request),
        abortSignal: controller.signal,
        // The default logs the raw error. `toSafeErrorMessage` logs it without the key.
        onError: () => undefined,
        onEnd: ({ usage }) => {
          const { model } = chatModel;
          const modelId = typeof model === "string" ? model : model.modelId;
          this.onSpend?.({ kind: "chat", usd: chatUsd(modelId, usage) });
        },
      });

      for await (const chunk of toUIMessageStream({
        stream: result.stream,
        sendReasoning: true,
        onError: (error) => toSafeErrorMessage(error, chatModel),
      })) {
        if (controller.signal.aborted) break;
        sender.send({ requestId: request.requestId, type: "chunk", chunk });
      }
      sender.send({ requestId: request.requestId, type: "done" });
    } catch (error) {
      if (controller.signal.aborted) {
        sender.send({ requestId: request.requestId, type: "done" });
        return;
      }
      const message = toSafeErrorMessage(error, chatModel);
      sender.send({ requestId: request.requestId, type: "error", message });
    } finally {
      this.activeRequests.delete(request.requestId);
    }
  }
}
