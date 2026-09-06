"use client";

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { UIMessage } from "ai";
import { ArrowUp, Check, Square } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  MessageScroller,
  MessageScrollerProvider,
} from "@/components/ui/message-scroller";
import { Message, MessageContent, MessageGroup } from "@/components/ui/message";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker";
import { useProjectStore } from "@/hooks/useProjectStore";
import { useComposerChat } from "@/hooks/useComposerChat";
import {
  useCompositionPlanEditorState,
  type ExternalPlanOpenRequest,
  type PlanEditorMountSource,
} from "@/hooks/useCompositionPlanEditorState";
import { useStableChatToolDeps } from "@/hooks/useStableChatToolDeps";
import { CompositionPlanEditorSessionHost } from "./CompositionPlanEditorSessionHost";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { AudioInpaintTarget } from "@/lib/music/audio-inpaint-preview";
import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import type { AudioStemSeparationTarget } from "@/lib/music/audio-stem-separation-preview";
import {
  buildChatContextRefs,
} from "@/lib/agent/chat-context-refs";
import { dismissChatContextRef } from "@/lib/agent/chat-context-dismiss";
import { cn } from "@/lib/utils";
import { ChatContextChips } from "./ChatContextChips";
import { ChatMessageLog } from "./ChatMessageLog";
import { ChatPreviewControls } from "./ChatPreviewControls";
import { MusicGenerationProgressMarker } from "./MusicGenerationProgress";
import type { AgentContextRef } from "../../../shared/agent-chat";

const TOOL_LABELS: Record<string, string> = {
  getProjectOverview: "Reading project",
  getMidiNotes: "Reading MIDI",
  editNotes: "Editing notes",
  generateChords: "Generating chords",
  generateBass: "Generating bass",
  generateDrums: "Generating drums",
  generateMelodyContinuation: "Generating melody",
  generateDropPack: "Generating drop pack",
  generateAudio: "Composing audio with ElevenLabs",
  draftCompositionPlan: "Drafting composition plan",
  generateAudioFromPlan: "Composing full arrangement with ElevenLabs",
  inpaintAudioSelection: "Regenerating audio selection with ElevenLabs",
  generateAudioWithReference: "Generating audio with reference conditioning",
  separateAudioStems: "Separating audio stems with ElevenLabs",
  createTrack: "Creating track",
  repeatClips: "Repeating clips",
  moveClips: "Moving clips",
  deleteClips: "Deleting clips",
  renameClip: "Renaming clip",
  splitClips: "Splitting clips",
  trimClip: "Trimming clip",
  moveClipsToTrack: "Moving clips to track",
  setTrackMute: "Updating track mute",
  setTrackSolo: "Updating track solo",
  addSection: "Editing sections",
  updateSection: "Editing sections",
  removeSection: "Editing sections",
  setTempo: "Setting tempo",
  setKey: "Setting key",
  setScale: "Setting scale",
};

export interface ChatPanelProps {
  /** When true, render body only (chrome owned by RightRail). */
  embedded?: boolean;
  open?: boolean;
  onClose?: () => void;
  /** Set when the user chose "Generate audio here" on a track lane. */
  audioTarget: AudioGenerationTarget | null;
  /** Set when the user chose "Regenerate selection" on an audio clip. */
  audioInpaintTarget?: AudioInpaintTarget | null;
  audioReferenceConditioningTarget?: AudioReferenceConditioningTarget | null;
  audioStemSeparationTarget?: AudioStemSeparationTarget | null;
  onAudioTargetClear: () => void;
  onAudioInpaintTargetClear: () => void;
  onAudioReferenceConditioningTargetClear: () => void;
  onAudioStemSeparationTargetClear: () => void;
  planOpenRequest?: ExternalPlanOpenRequest | null;
  onPlanOpenRequestHandled?: () => void;
  desktopWidth?: number;
  onDesktopWidthPreview?: (width: number) => void;
  onDesktopWidthChange?: (width: number) => void;
  desktopWidthBounds?: { min: number; max: number; default: number };
  mobileHeight?: number;
  onMobileHeightPreview?: (height: number) => void;
  onMobileHeightChange?: (height: number) => void;
  mobileHeightBounds?: { min: number; max: number; default: number };
  layoutBreakpoint?: number;
}

const MUSIC_TOOL_NAMES = new Set([
  "generateAudio",
  "draftCompositionPlan",
  "generateAudioFromPlan",
]);

function messageHasActiveMusicTool(message: UIMessage): boolean {
  return message.parts.some((part) => {
    if (!isToolPart(part) || !("state" in part)) {
      return false;
    }
    const toolName = getToolNameFromPart(part);
    if (!toolName || !MUSIC_TOOL_NAMES.has(toolName)) {
      return false;
    }
    const state = part.state as string;
    return state === "input-streaming" || state === "input-available";
  });
}

function getToolNameFromPart(part: UIMessage["parts"][number]): string | null {
  if (part.type === "dynamic-tool") return part.toolName;
  if (part.type.startsWith("tool-")) return part.type.slice("tool-".length);
  return null;
}

function isToolPart(part: UIMessage["parts"][number]): boolean {
  return part.type === "dynamic-tool" || part.type.startsWith("tool-");
}

function hasStreamingVisibleText(messages: UIMessage[]): boolean {
  const last = messages[messages.length - 1];
  if (!last || last.role !== "assistant") return false;
  return last.parts.some(
    (part) => part.type === "text" && part.text.trim().length > 0,
  );
}

function ToolMarker({
  part,
  partKey,
}: {
  part: UIMessage["parts"][number];
  partKey: string;
}) {
  const toolName = getToolNameFromPart(part);
  if (!toolName || !("state" in part)) return null;

  const label = TOOL_LABELS[toolName] ?? toolName;
  const state = part.state as string;
  const isInProgress =
    state === "input-streaming" || state === "input-available";
  const isDone = state === "output-available";
  const isError = state === "output-error";
  const errorText = isError && "errorText" in part ? part.errorText : undefined;

  return (
    <Marker key={partKey} className="text-xs">
      {isDone && (
        <MarkerIcon>
          <Check className="size-3.5 text-muted-foreground" />
        </MarkerIcon>
      )}
      <MarkerContent
        className={cn(
          isInProgress && "shimmer",
          isError && "text-destructive",
        )}
      >
        {isError && errorText ? `${label}: ${errorText}` : label}
      </MarkerContent>
    </Marker>
  );
}

function AssistantMessageParts({
  message,
}: {
  message: UIMessage;
}) {
  return (
    <MessageGroup className="gap-1.5">
      {message.parts.map((part, index) => {
        const partKey = `${message.id}-${index}`;

        if (part.type === "text") {
          if (!part.text) return null;
          return (
            <p
              key={partKey}
              className="text-sm leading-relaxed whitespace-pre-wrap"
            >
              {part.text}
            </p>
          );
        }

        if (part.type === "reasoning" || part.type === "step-start") {
          return null;
        }

        if (isToolPart(part)) {
          return <ToolMarker key={partKey} part={part} partKey={partKey} />;
        }

        return null;
      })}
    </MessageGroup>
  );
}

function UserMessageBubble({ message }: { message: UIMessage }) {
  let text = "";
  for (const part of message.parts) {
    if (part.type === "text") {
      text += part.text;
    }
  }

  if (!text) return null;

  return (
    <Message align="end">
      <MessageContent>
        <Bubble variant="secondary" align="end">
          <BubbleContent>{text}</BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  );
}

export function ChatPanel({
  embedded = false,
  audioTarget,
  audioInpaintTarget,
  audioReferenceConditioningTarget,
  audioStemSeparationTarget,
  onAudioTargetClear,
  onAudioInpaintTargetClear,
  onAudioReferenceConditioningTargetClear,
  onAudioStemSeparationTargetClear,
  planOpenRequest,
  onPlanOpenRequestHandled,
}: ChatPanelProps) {
  const { store, dispatch, projectGeneration } = useProjectStore();
  const [prompt, setPrompt] = useState("");
  const audioStemSeparationTargetRef = useRef(audioStemSeparationTarget);
  const audioReferenceConditioningTargetRef = useRef(audioReferenceConditioningTarget);
  useLayoutEffect(() => {
    audioStemSeparationTargetRef.current = audioStemSeparationTarget;
  });
  useLayoutEffect(() => {
    audioReferenceConditioningTargetRef.current = audioReferenceConditioningTarget;
  });

  const {
    messages,
    error,
    isBusy,
    sendChatMessage,
    stop,
    clearError,
    applyPreview,
    rejectPreview,
  } = useComposerChat({
    getAudioStemSeparationTarget: () =>
      audioStemSeparationTargetRef.current ?? null,
    getAudioReferenceConditioningTarget: () =>
      audioReferenceConditioningTargetRef.current ?? null,
  });

  const contextRefs = useMemo(
    () =>
      buildChatContextRefs(store.committed, {
        audioTarget,
        audioInpaintTarget,
        audioReferenceConditioningTarget,
        audioStemSeparationTarget,
      }),
    [
      audioInpaintTarget,
      audioReferenceConditioningTarget,
      audioStemSeparationTarget,
      audioTarget,
      store.committed,
    ],
  );

  const audioTrack = audioTarget
    ? store.committed.tracks.find((t) => t.id === audioTarget.trackId)
    : null;

  const referenceConditioningClip = audioReferenceConditioningTarget
    ? store.committed.tracks
        .flatMap((track) => (track.kind === "audio" ? track.clips : []))
        .find((clip) => clip.id === audioReferenceConditioningTarget.clipId)
    : undefined;

  const stemSeparationClip = audioStemSeparationTarget
    ? store.committed.tracks
        .flatMap((track) => (track.kind === "audio" ? track.clips : []))
        .find((clip) => clip.id === audioStemSeparationTarget.clipId)
    : undefined;

  const preview = store.preview;
  const showThinking = isBusy && !hasStreamingVisibleText(messages);

  const showMusicProgress = messages.some(messageHasActiveMusicTool);

  const persistenceKey = `${projectGeneration}:${store.committed.id}`;
  const [mountedPlanSource, setMountedPlanSource] =
    useState<PlanEditorMountSource | null>(null);
  const [planUnsupportedMessage, setPlanUnsupportedMessage] = useState<string | null>(
    null,
  );
  const clipPlanRequestRef = useRef(planOpenRequest);

  const {
    hasUnopenedChatDraft,
    canUseLatestChatDraft,
    createMountSourceFromLatestDraft,
    createMountSourceFromClipRequest,
  } = useCompositionPlanEditorState({ messages });

  useLayoutEffect(() => {
    setMountedPlanSource(null);
    setPlanUnsupportedMessage(null);
  }, [persistenceKey]);

  useLayoutEffect(() => {
    clipPlanRequestRef.current = planOpenRequest;
    if (!planOpenRequest) return;
    const source = createMountSourceFromClipRequest(planOpenRequest);
    if (source) {
      setMountedPlanSource(source);
      setPlanUnsupportedMessage(null);
    } else {
      setPlanUnsupportedMessage(
        "This clip plan includes unsupported sections and cannot be edited yet.",
      );
    }
  }, [createMountSourceFromClipRequest, planOpenRequest]);

  const planToolDeps = useStableChatToolDeps(store, dispatch, projectGeneration);

  const handleClosePlanEditor = useCallback(() => {
    setMountedPlanSource(null);
    setPlanUnsupportedMessage(null);
    if (clipPlanRequestRef.current) {
      onPlanOpenRequestHandled?.();
    }
  }, [onPlanOpenRequestHandled]);

  const handleOpenAvailableChatDraft = useCallback(() => {
    const source = createMountSourceFromLatestDraft();
    if (source) {
      setMountedPlanSource(source);
      setPlanUnsupportedMessage(null);
    }
  }, [createMountSourceFromLatestDraft]);

  const handleUseLatestChatDraft = useCallback(() => {
    const source = createMountSourceFromLatestDraft();
    if (source) {
      setMountedPlanSource(source);
      setPlanUnsupportedMessage(null);
    }
  }, [createMountSourceFromLatestDraft]);

  const handleSend = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || isBusy) return;

      const refs = buildChatContextRefs(store.committed, {
        audioTarget,
        audioInpaintTarget,
        audioReferenceConditioningTarget,
        audioStemSeparationTarget,
      });
      sendChatMessage(trimmed, refs.length > 0 ? refs : undefined);
      setPrompt("");
    },
    [
      audioInpaintTarget,
      audioReferenceConditioningTarget,
      audioStemSeparationTarget,
      audioTarget,
      isBusy,
      sendChatMessage,
      store.committed,
    ],
  );

  const dismissContextRef = useCallback(
    (ref: AgentContextRef) => {
      dismissChatContextRef({
        ref,
        project: store.committed,
        audioTarget,
        audioInpaintTarget,
        audioReferenceConditioningTarget,
        audioStemSeparationTarget,
        dispatch,
        onAudioTargetClear,
        onAudioInpaintTargetClear,
        onAudioReferenceConditioningTargetClear,
        onAudioStemSeparationTargetClear,
      });
    },
    [
      audioInpaintTarget,
      audioReferenceConditioningTarget,
      audioStemSeparationTarget,
      audioTarget,
      dispatch,
      onAudioInpaintTargetClear,
      onAudioReferenceConditioningTargetClear,
      onAudioStemSeparationTargetClear,
      onAudioTargetClear,
      store.committed,
    ],
  );

  return (
    <div
      className={cn(
        "editor-chat-panel",
        embedded ? "editor-chat-panel-embedded" : undefined,
      )}
      aria-label="Composer assistant"
    >
      <MessageScrollerProvider autoScroll>
        <MessageScroller className="editor-composer-messages">
          <ChatMessageLog
            messages={messages}
            isBusy={isBusy}
            showThinking={showThinking}
            onSuggestionSelect={handleSend}
            renderUserMessage={(message) => <UserMessageBubble message={message} />}
            renderAssistantMessage={(message) => (
              <AssistantMessageParts message={message} />
            )}
          />
          {showMusicProgress ? (
            <div className="px-4 pb-2">
              <MusicGenerationProgressMarker />
            </div>
          ) : null}
        </MessageScroller>
      </MessageScrollerProvider>

      {error && (
        <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-2 text-xs text-destructive">
          <span className="min-w-0 flex-1">{error.message}</span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={clearError}
          >
            Dismiss
          </Button>
        </div>
      )}

      {preview && (
        <ChatPreviewControls
          preview={preview}
          isBusy={isBusy}
          onSelectTake={(takeId) =>
            dispatch({ type: "SET_ACTIVE_TAKE", takeId })
          }
          onApply={applyPreview}
          onReject={rejectPreview}
        />
      )}

      {hasUnopenedChatDraft && !mountedPlanSource && (
        <section className="editor-plan-draft-card" aria-label="Available composition plan">
          <p>A composition plan draft is available from chat.</p>
          <Button type="button" size="sm" variant="secondary" onClick={handleOpenAvailableChatDraft}>
            Open composition plan
          </Button>
        </section>
      )}

      {planUnsupportedMessage && !mountedPlanSource && (
        <section className="editor-plan-editor" aria-label="Composition plan editor">
          <p className="editor-plan-unsupported">{planUnsupportedMessage}</p>
        </section>
      )}

      {mountedPlanSource && (
        <CompositionPlanEditorSessionHost
          key={`${persistenceKey}:${mountedPlanSource.sourceKey}:${mountedPlanSource.sourceKind}`}
          source={mountedPlanSource}
          project={store.committed}
          projectGeneration={projectGeneration}
          audioTarget={audioTarget}
          toolDeps={planToolDeps}
          onClose={handleClosePlanEditor}
          canUseLatestChatDraft={canUseLatestChatDraft(mountedPlanSource)}
          onUseLatestChatDraft={handleUseLatestChatDraft}
          composerBusy={isBusy}
          previewActive={preview != null}
        />
      )}

      <form
        className="editor-composer-form"
        onSubmit={(e) => {
          e.preventDefault();
          handleSend(prompt);
        }}
      >
        <ChatContextChips
          contextRefs={contextRefs}
          audioTarget={audioTarget}
          audioInpaintTarget={audioInpaintTarget}
          audioReferenceConditioningTarget={audioReferenceConditioningTarget}
          audioStemSeparationTarget={audioStemSeparationTarget}
          audioTrack={audioTrack}
          referenceConditioningClipName={referenceConditioningClip?.name}
          stemSeparationClipName={stemSeparationClip?.name}
          onDismissContextRef={dismissContextRef}
          onAudioTargetClear={onAudioTargetClear}
          onAudioInpaintTargetClear={onAudioInpaintTargetClear}
          onAudioReferenceConditioningTargetClear={onAudioReferenceConditioningTargetClear}
          onAudioStemSeparationTargetClear={onAudioStemSeparationTargetClear}
        />

        <div className="relative">
          <Textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ask Composer anything…"
            className="min-h-10 max-h-40 resize-none pr-10 text-sm"
            rows={1}
            aria-label="Composer prompt"
            disabled={isBusy}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend(prompt);
              }
            }}
          />
          {isBusy ? (
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              className="absolute right-1.5 bottom-1.5"
              onClick={stop}
              aria-label="Stop generation"
            >
              <Square size={14} />
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon-sm"
              className="absolute right-1.5 bottom-1.5"
              disabled={!prompt.trim()}
              aria-label="Send message"
            >
              <ArrowUp size={14} />
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
