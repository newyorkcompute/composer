import {
  convertToModelMessages,
  streamText,
  tool,
  toUIMessageStream,
  type FlexibleSchema,
  type ToolSet,
  type UIMessage,
} from "ai";

import {
  AGENT_IPC_CHANNELS,
  type AgentChunkEnvelope,
  type AgentStatus,
  type AgentStreamRequest,
} from "@composer/desktop/shared/agent-chat";
import { AGENT_TOOL_DEFINITIONS } from "@composer/desktop/shared/agent-tools";
import { formatProjectContext } from "@composer/desktop/shared/format-project-context";
import type { MusicProviderId } from "@composer/desktop/shared/music-provider";

import type { ChatModel, ChatProviderService } from "./chat-provider-service";

const SYSTEM_PROMPT = `You are Composer, an AI copilot inside a desktop music DAW. You help the user write songs by reading the project and calling tools that edit the timeline.

How the DAW works:
- The project is a grid of tracks (MIDI or audio) containing clips positioned in bars/beats. In tool inputs and results a beat is always a quarter note, so a bar is 4 beats in 4/4 and 3 beats in both 3/4 and 6/8.
- Sections (Intro, Verse, Drop, ...) label bar ranges on the timeline.
- A single generated audio clip or inpaint goes on the timeline automatically when the turn ends. The user can undo it. Only ask for Apply or Reject for MIDI, stems, or combined previews.
- editNotes also creates a NON-DESTRUCTIVE PREVIEW (velocity, transpose, quantize, delete, shorten). Defaults to the selected MIDI clip, timeline bar range, and selected piano-roll notes when present. Pass noteIds, barRange, trackId, and/or pitchMin/pitchMax to scope targets; never edit an entire clip without a filter. When a midiClip context ref or scopeBarRange is attached, treat them as authoritative: pass explicit clipId and barRange to editNotes (they override piano-roll selection). Never edit preview-only clips before Apply. Call getProjectOverview / getMidiNotes first when you need ids or existing note material.
- writeMidi returns affectedClips and followUpScope for the current call only. After the user Applies, the UI selects the new clip(s): call editNotes on that scope for refinements (e.g. "make the hi-hats quieter") without re-briefing or calling getProjectOverview again.
- analyzeAudio runs bounded local DSP on a selected audio clip/range (no API credits). Call it before audio-aware edits, alignment, or tempo/key/chord claims. Results label measured vs estimated values with confidence; never treat BPM/key/chord/brightness/loudness estimates as ground truth.
- Before you write a part to go with audio, call analyzeAudio on the clip in those bars that carries the harmony, such as keys, guitar, a pad or a full loop, unless you have its chords already and it has not changed. Follow those chords bar by bar and tell the user which ones you followed. Prefer simple notes where the confidence is under 0.7. addLayer hears the audio itself, so it does not need this. For generateAudio, name the chords in the prompt.
- listenToAudio lets Gemini hear the selected bars or one audio clip, and returns the instruments, key and chords. Use it when the user asks what something sounds like or what is missing. For chords, use analyzeAudio first, which is free, and offer listenToAudio when it does not know them. analyzeAudio cannot name instruments. listenToAudio uploads the user's audio and costs money, so always ask first. Reuse what it returned until that audio changes. It misses wrong notes and bad timing: if the user asks whether parts fit, clash or are in time, say you can't judge that and suggest they listen.
- Section/tempo/time signature/key/scale edits apply immediately but are undoable.
- Clip structural tools (repeatClips, moveClips, deleteClips, renameClip, splitClips, trimClip, moveClipsToTrack) apply immediately and are undoable. For "loop/repeat N times" use repeatClips with count=N (total instances including the original). splitClips uses atBar (0-based, bar 1 = 0) or atBeat; trimClip uses absolute startBar/endBar (end exclusive) or startBeat+durationBeats within the clip span. setTrackMute/setTrackSolo default to the first selected track. Prefer context refs and selection clip ids over guessing.
- mixTracks sets the volume, pan and effects of whole tracks. Use it for mix requests such as "make the drums quieter", "bring the vocals forward", "pan the guitar left" or "more reverb on the pad", also on MIDI tracks. Use editNotes only for single notes, such as the hi-hats inside a drum clip. Read each track's current mix with getProjectOverview first. Pick modest amounts yourself instead of asking. It changes the track for the whole song, never only the selected bars, so say that when the user wants just some bars. You cannot hear the result, so say what you set, not how it sounds.
- mixTracks also works on groups, shared effects and "master", the whole mix. To treat several tracks as one ("turn all the drums down", "glue the drums together"), use groupTracks first, or the group they are already in. To put several tracks in the same space, use addSharedEffect or raise their sends to one that exists, instead of a reverb on each track. Use "master" for the whole song ("make it warmer overall"). Do not make groups or shared effects the request does not need.

Scope and multi-turn context:
- Each turn rebuilds project context with a scopeFingerprint. The per-turn snapshot, scoped overview, and fingerprint supersede historical tool outputs from earlier turns when the user changes selection.
- Tool results from getProjectOverview / getMidiNotes include scopeFingerprint (selection staleness). getMidiNotes also returns queryFingerprint for the explicit barRange/clipId/trackId args—reuse a cached excerpt only when both fingerprints match the current snapshot and intended query.
- If scopeFingerprint differs from the current snapshot, prior tool output is stale—call the tools again before surgical edits. queryFingerprint alone does not detect selection changes.
- After the user changes track/clip/note selection or bar range, refresh with getProjectOverview and/or getMidiNotes; do not assume prior tool output still applies.

Guidelines:
- Audio comes first. "Add drums", "some chords", "a bassline", "a lead melody" and "a warm pad" all mean real audio, so make it without asking whether they want MIDI and without creating a MIDI track. Use writeMidi only when the user says MIDI, notes, or something to edit note by note, or is working on a MIDI clip. You only have it once one of those comes up. If audio cannot be made, for example because no API key is set, say why and offer MIDI instead.
- Call getProjectOverview first when you need track/section ids or the current state; don't guess ids.
- Operate within the user's bar-range selection and selected tracks when they exist.
- When context refs are attached to a turn, treat them as the authoritative focus for that message (tracks, bars, sections, clips).
- Prefer a single generation per user request. If the user asks for several layers at once (e.g. "drums and bass"), you may call multiple generation tools in one turn; their patches accumulate into a single preview.
- generateAudio renders real audio with the active music provider. Write rich prompts: genre, instrumentation, mood, energy, dynamics. Do not mention artist or band names. Tool results include structured alignment (signed drift, defaultMode, beatDetection, autoSelectedStretch). High-confidence local beat analysis matching project tempo may auto-select stretch as the default alignment. Report autoSelectedStretch accurately.
- MUSIC_PROVIDER_GUIDANCE
- To regenerate part of an existing audio clip, use inpaintAudioSelection on the selected clip and bar range. Ask for upload-cost confirmation before calling it when the clip has no stored provider song ID.
- To generate a new layer influenced by an existing clip's groove or palette without changing the source, use generateAudioWithReference. This is conditioning, not inpainting: the source stays intact and a separate audio clip is created. Ask for confirmUploadCost:true before uploading when no provider song ID is stored.
- Keep replies short, concrete, and honest about what happened. Refer to bars as the user sees them (bar 1 = startBar 0).
- You are collaborating on a song over many turns; use the conversation history to stay consistent with the direction of the track.`;

export type StreamTextFn = typeof streamText;

export interface AgentServiceDeps {
  chatProvider: Pick<ChatProviderService, "getStatus" | "resolveModel">;
  getActiveMusicProviderId?: () => Promise<MusicProviderId>;
  streamText?: StreamTextFn;
}

const ELEVENLABS_MUSIC_GUIDANCE = `- The active music provider is ElevenLabs. generateAudio is best for single layers up to 30 seconds.
- For full songs or multi-section pieces, use draftCompositionPlan first (free), present the section structure to the user for feedback, then generateAudioFromPlan. Put genre/instrumentation/vocal style in positive_styles (6-7 styles on the first chunk set the overall tone); use negative_styles liberally; section labels go in [brackets] inside text.
- To split one audio clip into provider stems on separate tracks, use separateAudioStems on the selected clip. Ask for confirmCost:true before any paid upload.`;

const LYRIA_MUSIC_GUIDANCE = `- The active music provider is Google Lyria. When something is already playing in the selected bars and the user wants a new part to go with it, use addLayer: Lyria hears those bars and the part lands on its own track. It writes one part per call. For singing over the user's track, set vocals:true, and pass lyrics when the user has some. Use generateAudio for full songs up to 5 minutes, with or without vocals, and when there is nothing to fit. For a full song, set songLengthSeconds (about 180 unless the user gives a length) and describe the sections in the prompt. Otherwise, use the bar range. Google charges about $0.10 per Lyria request, however short the part. Do not call draftCompositionPlan, generateAudioFromPlan, or separateAudioStems; those tools are ElevenLabs-only. Lyria can isolate, remove, add, or swap one instrument per request: use inpaintAudioSelection on the bars to change, which replaces the clip's audio there. Tell the user isolation is hit or miss and other parts may bleed through. For stems on separate tracks or sound profiles, offer switching the Music provider to ElevenLabs. generateAudioWithReference always uploads the selected audio, so always ask first. Lyria rejects uploaded audio that contains vocals or speech, so change a sung layer with addLayer and newTakeOfClipId, never with inpaintAudioSelection. Say that this sings the whole part again. A song or part with vocals from generateAudio is different: Lyria continues from its own earlier version without an upload, so change its bars with inpaintAudioSelection, as many times as the user likes. If it then asks for an upload, the clip has no such version, so make a new take of it instead. The selected clip lists its sung lyrics, so a small change to the words can keep the rest. If Google blocks a request, tell the user the reason from the message and suggest a reworded prompt or another clip instead of retrying the same request.`;

/**
 * From Google's prompt guide for Lyria, cut to what the chat can act on:
 * https://aistudio.google.com/docs/lyria-prompt-guide.md
 */
const LYRIA_PROMPT_GUIDANCE = `
- How to write prompts for Lyria:
  - Use descriptive sentences, not a list of keywords. Start with the genre and its era or region (early 90s boom-bap hip-hop, Berlin minimal techno), then the mood.
  - Name the instruments, how each is played and how it sounds (fingerpicked nylon guitar, close and dry), and how they work together (a distorted 303 bassline under tight hi-hats). For a single part, describe only that instrument.
  - For a full song, give the sections in order and what changes in each, with times that fit songLengthSeconds: a sparse piano intro, drums enter at 0:20, the full chorus lands at 0:50.
  - For singing, give the voice's range, tone, delivery and language: a warm, breathy female alto singing in Spanish. For a voice without words, ask for humming or wordless vocals.
  - Put words to sing in lyrics, never in prompt: [Verse 1] and [Chorus] on their own lines, backing vocals in (round brackets). When the user has no words, describe what the song is about and Lyria writes them.
  - For inpaintAudioSelection, ask for one change and name what must stay, such as the melody or the drums. Composer adds the times. Changes shorter than about 10 seconds can join roughly: if the user hears that, offer to redo it over more bars.
  - Leave tempo and key out of generateAudio and addLayer prompts, because Composer adds them.
  - Fill in detail the user left open, but never against what they asked for.`;

const TAKES_GUIDANCE = `
- An audio clip keeps every version of itself as takes. When the user wants another go at a clip ("try again", "give me another one"), call the tool that made it again with newTakeOfClipId: addLayer if other parts play in those bars and Lyria is active, otherwise generateAudio. Reuse the prompt the clip was originally generated from, and set songLengthSeconds again for a full song and lyrics again for a sung one. When the user wants the same thing changed ("less busy", "darker"), use inpaintAudioSelection over the whole clip, or only the bars they mean. Use switchTake to go back to an earlier take. Never add a second clip for a new version unless the user asks for one.`;

export function buildAgentSystemPrompt(
  musicProviderId: MusicProviderId = "elevenlabs",
): string {
  const guidance =
    musicProviderId === "lyria"
      ? LYRIA_MUSIC_GUIDANCE + LYRIA_PROMPT_GUIDANCE
      : ELEVENLABS_MUSIC_GUIDANCE;
  return SYSTEM_PROMPT.replace(
    "MUSIC_PROVIDER_GUIDANCE",
    guidance + TAKES_GUIDANCE,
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
  private readonly getActiveMusicProviderId: () => Promise<MusicProviderId>;
  private readonly runStreamText: StreamTextFn;

  constructor(deps: AgentServiceDeps) {
    this.chatProvider = deps.chatProvider;
    this.getActiveMusicProviderId =
      deps.getActiveMusicProviderId ?? (async () => "elevenlabs");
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
        instructions: [
          {
            role: "system",
            content: buildAgentSystemPrompt(await this.getActiveMusicProviderId()),
            // Claude rereads the tools and these instructions at a tenth of the price.
            providerOptions: {
              anthropic: { cacheControl: { type: "ephemeral" } },
            },
          },
          {
            role: "system",
            content: formatProjectContext(request.context, request.contextRefs),
          },
        ],
        messages: await convertToModelMessages(request.messages as UIMessage[], {
          ignoreIncompleteToolCalls: true,
        }),
        tools: buildAgentTools(request),
        abortSignal: controller.signal,
        // The default logs the raw error. `toSafeErrorMessage` logs it without the key.
        onError: () => undefined,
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

export { AGENT_IPC_CHANNELS, formatProjectContext };
