import { createOpenAI } from "@ai-sdk/openai";
import {
  convertToModelMessages,
  streamText,
  tool,
  type FlexibleSchema,
  type ToolSet,
  type UIMessage,
} from "ai";

import {
  AGENT_IPC_CHANNELS,
  type AgentChunkEnvelope,
  type AgentContextRef,
  type AgentStreamRequest,
} from "@composer/desktop/shared/agent-chat";
import { AGENT_TOOL_DEFINITIONS } from "@composer/desktop/shared/agent-tools";
import type { ComposerProjectContext } from "@composer/desktop/shared/composer-planner-schema";

const DEFAULT_OPENAI_MODEL = "gpt-5.4-mini";

const SYSTEM_PROMPT = `You are Composer, an AI copilot inside a desktop music DAW. You help the user write songs by reading the project and calling tools that edit the timeline.

How the DAW works:
- The project is a grid of tracks (MIDI or audio) containing clips positioned in bars/beats.
- Sections (Intro, Verse, Drop, ...) label bar ranges on the timeline.
- MIDI and audio generation tools create NON-DESTRUCTIVE PREVIEWS. The user must click Apply in the UI to keep them, or Reject to discard. Never claim a preview was permanently added.
- editNotes also creates a NON-DESTRUCTIVE PREVIEW (velocity, transpose, quantize, delete, shorten). Defaults to the selected MIDI clip, timeline bar range, and selected piano-roll notes when present. Pass noteIds, barRange, and/or pitchMin/pitchMax to scope targets; never edit an entire clip without a filter. Call getProjectOverview / getMidiNotes first when you need ids or existing note material.
- analyzeAudio runs bounded local DSP on a selected audio clip/range (no API credits). Call it before audio-aware edits, alignment, or tempo/key claims. Results label measured vs estimated values with confidence; never treat BPM/key/brightness/loudness estimates as ground truth.
- Section/tempo/key/scale edits apply immediately but are undoable.
- Clip structural tools (repeatClips, moveClips, deleteClips, renameClip, splitClips, trimClip, moveClipsToTrack) apply immediately and are undoable. For "loop/repeat N times" use repeatClips with count=N (total instances including the original). splitClips uses atBar (0-based, bar 1 = 0) or atBeat; trimClip uses absolute startBar/endBar (end exclusive) or startBeat+durationBeats within the clip span. setTrackMute/setTrackSolo default to the first selected track. Prefer context refs and selection clip ids over guessing.

Guidelines:
- Call getProjectOverview first when you need track/section ids or the current state; don't guess ids.
- Operate within the user's bar-range selection and selected tracks when they exist.
- When context refs are attached to a turn, treat them as the authoritative focus for that message (tracks, bars, sections, clips).
- Prefer one generation preview per user request. If the user asks for several layers at once (e.g. "drums and bass"), you may call multiple generation tools in one turn; their patches accumulate into a single preview.
- generateAudio renders real audio via ElevenLabs Music. Write rich prompts: genre, instrumentation, mood, energy, dynamics. Do not mention artist or band names. Tool results include structured alignment (signed drift, defaultMode, beatDetection, autoSelectedStretch). High-confidence local beat analysis matching project tempo may auto-select stretch as the default preview take—report autoSelectedStretch accurately, distinguish that default from an explicit user take switch, and never claim the user chose stretch unless they switched preview takes.
- For full songs or multi-section pieces, use draftCompositionPlan first (free), present the section structure to the user for feedback, then generateAudioFromPlan. Put genre/instrumentation/vocal style in positive_styles (6-7 styles on the first chunk set the overall tone); use negative_styles liberally; section labels go in [brackets] inside text.
- To regenerate part of an existing audio clip, use inpaintAudioSelection on the selected clip and bar range. Ask for upload-cost confirmation before calling it when the clip has no stored provider song ID.
- To generate a new layer influenced by an existing clip's groove or palette without changing the source, use generateAudioWithReference. This is conditioning, not inpainting: the source stays intact and a separate preview is created. Ask for confirmUploadCost:true before uploading when no provider song ID is stored.
- To split one audio clip into provider stems on separate tracks, use separateAudioStems on the selected clip. Ask for confirmCost:true before any paid upload.
- Keep replies short, concrete, and honest about what happened. Refer to bars as the user sees them (bar 1 = startBar 0).
- You are collaborating on a song over many turns; use the conversation history to stay consistent with the direction of the track.`;

function getOpenAIProvider() {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return null;
  const baseURL = process.env.OPENAI_BASE_URL?.trim();
  return createOpenAI({ apiKey, ...(baseURL ? { baseURL } : {}) });
}

function getModelId(): string {
  return process.env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL;
}

function buildAgentTools(): ToolSet {
  const tools: ToolSet = {};
  for (const [name, definition] of Object.entries(AGENT_TOOL_DEFINITIONS)) {
    // No `execute`: every tool runs client-side in the renderer.
    tools[name] = tool({
      description: definition.description,
      inputSchema: definition.inputSchema as FlexibleSchema<unknown>,
    });
  }
  return tools;
}

function formatContextRef(ref: AgentContextRef): string {
  switch (ref.kind) {
    case "track":
      return `- Track "${ref.name}" (${ref.trackKind}, id=${ref.trackId})`;
    case "section":
      return `- Section "${ref.name}" (bars ${ref.startBar + 1}-${ref.endBar}, id=${ref.sectionId})`;
    case "barRange":
      return `- Bar range ${ref.startBar + 1}-${ref.endBar} (startBar=${ref.startBar}, endBar=${ref.endBar})`;
    case "audioClip":
      return `- Audio clip "${ref.name}" (id=${ref.clipId}, track=${ref.trackId})${
        ref.generationPrompt ? ` originally generated from prompt: "${ref.generationPrompt}"` : ""
      }`;
    case "midiClip":
      return `- MIDI clip "${ref.name}" (id=${ref.clipId}, track=${ref.trackId})`;
  }
}

function formatProjectContext(
  context: ComposerProjectContext,
  contextRefs: AgentContextRef[] | undefined,
): string {
  const scope = context.barRange
    ? `bars ${context.barRange.startBar + 1}-${context.barRange.endBar} (startBar=${context.barRange.startBar}, endBar=${context.barRange.endBar})`
    : "no bar-range selection (full project)";
  const selectedTracks =
    context.selectedTrackIds.length > 0
      ? context.selectedTrackIds
          .map((id) => context.tracks.find((t) => t.id === id)?.name ?? id)
          .join(", ")
      : "none";
  const trackLines = context.tracks
    .map((t) => `- ${t.name} (${t.kind}, ${t.clipCount} clips, id=${t.id})`)
    .join("\n");

  const lines = [
    `Current project snapshot (may be stale; use getProjectOverview for authoritative state):`,
    `Project: ${context.name}`,
    `Tempo: ${context.tempo} BPM`,
    `Key/scale: ${context.key} ${context.scale}`,
    `Selection scope: ${scope}`,
    `Selected tracks: ${selectedTracks}`,
    `Tracks:`,
    trackLines,
  ];

  if (contextRefs && contextRefs.length > 0) {
    lines.push("", "The user attached this context to their message:");
    lines.push(...contextRefs.map(formatContextRef));
  }

  return lines.join("\n");
}

export class AgentNotConfiguredError extends Error {
  constructor() {
    super(
      "No OpenAI API key is configured. Add OPENAI_API_KEY to your .env to enable the Composer agent.",
    );
    this.name = "AgentNotConfiguredError";
  }
}

export interface AgentChunkSender {
  send(envelope: AgentChunkEnvelope): void;
}

export class AgentService {
  private readonly activeRequests = new Map<string, AbortController>();

  isConfigured(): boolean {
    return Boolean(process.env.OPENAI_API_KEY?.trim());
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
    const provider = getOpenAIProvider();
    if (!provider) {
      throw new AgentNotConfiguredError();
    }

    const controller = new AbortController();
    this.activeRequests.set(request.requestId, controller);

    try {
      const result = streamText({
        model: provider(getModelId()),
        system: `${SYSTEM_PROMPT}\n\n${formatProjectContext(request.context, request.contextRefs)}`,
        messages: await convertToModelMessages(request.messages as UIMessage[], {
          ignoreIncompleteToolCalls: true,
        }),
        tools: buildAgentTools(),
        abortSignal: controller.signal,
      });

      for await (const chunk of result.toUIMessageStream({
        sendReasoning: true,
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
      const message =
        error instanceof Error ? error.message : "Agent request failed.";
      console.error("Composer agent stream failed:", message);
      sender.send({ requestId: request.requestId, type: "error", message });
    } finally {
      this.activeRequests.delete(request.requestId);
    }
  }
}

export { AGENT_IPC_CHANNELS };
