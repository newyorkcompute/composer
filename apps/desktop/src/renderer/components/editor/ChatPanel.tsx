"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type TransitionEvent } from "react";
import type { UIMessage } from "ai";
import { ArrowUp, Check, Sparkles, Square, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";
import { Message, MessageContent, MessageGroup } from "@/components/ui/message";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker";
import { PanelResizeSeparator } from "./PanelResizeSeparator";
import { useProjectStore } from "@/hooks/useProjectStore";
import { useComposerChat } from "@/hooks/useComposerChat";
import type { AgentContextRef } from "../../../shared/agent-chat";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import {
  buildChatContextRefs,
  chatContextRefKey,
} from "@/lib/agent/chat-context-refs";
import { cn } from "@/lib/utils";

const SUGGESTIONS = [
  "Add four-on-the-floor drums",
  "Write a bass groove for bars 9–16",
  "Generate a dreamy synth pad audio layer",
  "Create an Intro and Drop section structure",
] as const;

const TOOL_LABELS: Record<string, string> = {
  getProjectOverview: "Reading project",
  getMidiNotes: "Reading MIDI",
  generateChords: "Generating chords",
  generateBass: "Generating bass",
  generateDrums: "Generating drums",
  generateMelodyContinuation: "Generating melody",
  generateDropPack: "Generating drop pack",
  generateAudio: "Composing audio with ElevenLabs",
  draftCompositionPlan: "Drafting composition plan",
  generateAudioFromPlan: "Composing full arrangement with ElevenLabs",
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

const COMPOSER_EXIT_FALLBACK_MS = 250;

export interface ChatPanelProps {
  open: boolean;
  onExitComplete?: () => void;
  onClose?: () => void;
  /** Set when the user chose "Generate audio here" on a track lane. */
  audioTarget: AudioGenerationTarget | null;
  onAudioTargetClear: () => void;
  desktopWidth: number;
  onDesktopWidthPreview: (width: number) => void;
  onDesktopWidthChange: (width: number) => void;
  desktopWidthBounds: { min: number; max: number; default: number };
  mobileHeight: number;
  onMobileHeightPreview: (height: number) => void;
  onMobileHeightChange: (height: number) => void;
  mobileHeightBounds: { min: number; max: number; default: number };
  layoutBreakpoint: number;
}

function formatBarRange(startBar: number, endBar: number): string {
  return `Bars ${startBar + 1}–${endBar}`;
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

function formatContextRefLabel(ref: AgentContextRef): string {
  switch (ref.kind) {
    case "barRange":
      return formatBarRange(ref.startBar, ref.endBar);
    case "track":
      return ref.name;
    case "section":
      return ref.name;
    case "audioClip":
      return `Clip · ${ref.name}`;
    case "midiClip":
      return `MIDI · ${ref.name}`;
  }
}

/** Media kind for chip coloring — matches arrangement clip colors. */
function contextChipMediaKind(
  ref: AgentContextRef,
): "midi" | "audio" | null {
  if (ref.kind === "midiClip") return "midi";
  if (ref.kind === "audioClip") return "audio";
  if (ref.kind === "track") return ref.trackKind;
  return null;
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
  const text = message.parts
    .filter((part) => part.type === "text")
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("");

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
  open,
  onExitComplete,
  onClose,
  audioTarget,
  onAudioTargetClear,
  desktopWidth,
  onDesktopWidthPreview,
  onDesktopWidthChange,
  desktopWidthBounds,
  mobileHeight,
  onMobileHeightPreview,
  onMobileHeightChange,
  mobileHeightBounds,
  layoutBreakpoint,
}: ChatPanelProps) {
  const { store, dispatch } = useProjectStore();
  const {
    messages,
    error,
    isBusy,
    sendChatMessage,
    stop,
    clearError,
    applyPreview,
    rejectPreview,
  } = useComposerChat();

  const [prompt, setPrompt] = useState("");
  const [isNarrowLayout, setIsNarrowLayout] = useState(false);
  const exitFallbackTimeoutRef = useRef<number | null>(null);
  const exitNotifiedRef = useRef(false);
  const onExitCompleteRef = useRef(onExitComplete);
  onExitCompleteRef.current = onExitComplete;

  const clearExitFallback = useCallback(() => {
    if (exitFallbackTimeoutRef.current !== null) {
      window.clearTimeout(exitFallbackTimeoutRef.current);
      exitFallbackTimeoutRef.current = null;
    }
  }, []);

  const notifyExitComplete = useCallback(() => {
    if (exitNotifiedRef.current) return;
    exitNotifiedRef.current = true;
    clearExitFallback();
    onExitCompleteRef.current?.();
  }, [clearExitFallback]);

  useEffect(() => {
    if (open) {
      exitNotifiedRef.current = false;
      clearExitFallback();
      return;
    }
    exitNotifiedRef.current = false;
    clearExitFallback();
    exitFallbackTimeoutRef.current = window.setTimeout(() => {
      exitFallbackTimeoutRef.current = null;
      notifyExitComplete();
    }, COMPOSER_EXIT_FALLBACK_MS);
    return clearExitFallback;
  }, [clearExitFallback, notifyExitComplete, open]);

  const handleComposerTransitionEnd = useCallback(
    (event: TransitionEvent<HTMLElement>) => {
      if (event.target !== event.currentTarget) return;
      if (event.propertyName !== "transform" && event.propertyName !== "opacity") {
        return;
      }
      if (open) return;
      notifyExitComplete();
    },
    [notifyExitComplete, open],
  );

  useEffect(() => {
    const mediaQuery = window.matchMedia(`(max-width: ${layoutBreakpoint}px)`);
    const updateLayout = () => setIsNarrowLayout(mediaQuery.matches);
    updateLayout();
    mediaQuery.addEventListener("change", updateLayout);
    return () => mediaQuery.removeEventListener("change", updateLayout);
  }, [layoutBreakpoint]);

  const contextRefs = useMemo(
    () => buildChatContextRefs(store.committed, { audioTarget }),
    [audioTarget, store.committed],
  );

  const audioTrack = audioTarget
    ? store.committed.tracks.find((t) => t.id === audioTarget.trackId)
    : null;

  const preview = store.preview;
  const activeTake = preview?.takes.find((t) => t.id === preview.activeTakeId);
  const showThinking = isBusy && !hasStreamingVisibleText(messages);

  const handleSend = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || isBusy) return;

      const refs = buildChatContextRefs(store.committed, { audioTarget });
      sendChatMessage(trimmed, refs.length > 0 ? refs : undefined);
      setPrompt("");
    },
    [audioTarget, isBusy, sendChatMessage, store.committed],
  );

  const dismissContextRef = useCallback(
    (ref: AgentContextRef) => {
      const selection = store.committed.selection;

      switch (ref.kind) {
        case "barRange": {
          const matchesSelection =
            selection.barRange?.startBar === ref.startBar &&
            selection.barRange?.endBar === ref.endBar;
          const matchesAudioTarget =
            audioTarget?.barRange.startBar === ref.startBar &&
            audioTarget?.barRange.endBar === ref.endBar;
          if (matchesSelection) {
            dispatch({
              type: "SET_SELECTION",
              selection: { ...selection, barRange: null },
            });
          }
          if (matchesAudioTarget) {
            onAudioTargetClear();
          }
          break;
        }
        case "track": {
          dispatch({
            type: "SET_SELECTION",
            selection: {
              ...selection,
              trackIds: selection.trackIds.filter((id) => id !== ref.trackId),
            },
          });
          if (audioTarget?.trackId === ref.trackId) {
            onAudioTargetClear();
          }
          break;
        }
        case "section":
          dispatch({
            type: "SET_SELECTION",
            selection: { ...selection, barRange: null },
          });
          break;
        case "audioClip":
        case "midiClip":
          dispatch({
            type: "SET_SELECTION",
            selection: {
              ...selection,
              clipIds: selection.clipIds.filter((id) => id !== ref.clipId),
            },
          });
          break;
      }
    },
    [audioTarget, dispatch, onAudioTargetClear, store.committed.selection],
  );

  return (
    <aside
      className="editor-composer"
      aria-label="Composer assistant"
      data-state={open ? "open" : "closed"}
      aria-hidden={!open}
      inert={!open ? true : undefined}
      onTransitionEnd={handleComposerTransitionEnd}
    >
      <PanelResizeSeparator
        orientation="vertical"
        value={desktopWidth}
        min={desktopWidthBounds.min}
        max={desktopWidthBounds.max}
        defaultValue={desktopWidthBounds.default}
        onChange={onDesktopWidthPreview}
        onCommit={onDesktopWidthChange}
        className="editor-resize-handle-composer-desktop"
        label="Resize Composer panel. Drag left to widen, right to narrow. Double-click to reset."
        hidden={isNarrowLayout}
      />
      <PanelResizeSeparator
        orientation="horizontal"
        value={mobileHeight}
        min={mobileHeightBounds.min}
        max={mobileHeightBounds.max}
        defaultValue={mobileHeightBounds.default}
        onChange={onMobileHeightPreview}
        onCommit={onMobileHeightChange}
        className="editor-resize-handle-composer-mobile"
        label="Resize Composer panel. Drag up to expand, down to shrink. Double-click to reset."
        hidden={!isNarrowLayout}
      />

      <header className="editor-composer-header">
        <Sparkles size={16} className="text-muted-foreground" aria-hidden />
        <h2 className="text-sm font-semibold">Composer</h2>
        {onClose && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="ml-auto"
            onClick={onClose}
            aria-label="Hide Composer"
          >
            <X size={14} />
          </Button>
        )}
      </header>

      <MessageScrollerProvider autoScroll>
        <MessageScroller className="editor-composer-messages">
          <MessageScrollerViewport>
            <MessageScrollerContent
              className="gap-4 px-4 py-3"
              role="log"
              aria-live="polite"
            >
              {messages.length === 0 ? (
                <div className="flex min-h-full flex-col items-center justify-center gap-4 py-8 text-center">
                  <p className="text-sm text-muted-foreground">
                    Select bars, tracks, or clips, then describe what you want…
                  </p>
                  <div className="flex max-w-full flex-wrap justify-center gap-2">
                    {SUGGESTIONS.map((suggestion) => (
                      <Button
                        key={suggestion}
                        type="button"
                        variant="outline"
                        size="xs"
                        className="h-auto rounded-md px-2 py-1 text-xs font-normal text-muted-foreground"
                        disabled={isBusy}
                        onClick={() => handleSend(suggestion)}
                      >
                        {suggestion}
                      </Button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((message) => {
                  if (message.role === "user") {
                    return (
                      <MessageScrollerItem
                        key={message.id}
                        messageId={message.id}
                      >
                        <UserMessageBubble message={message} />
                      </MessageScrollerItem>
                    );
                  }

                  if (message.role === "assistant") {
                    return (
                      <MessageScrollerItem
                        key={message.id}
                        messageId={message.id}
                      >
                        <AssistantMessageParts message={message} />
                      </MessageScrollerItem>
                    );
                  }

                  return null;
                })
              )}

              {showThinking && (
                <MessageScrollerItem>
                  <p className="text-xs text-muted-foreground shimmer">
                    Thinking…
                  </p>
                </MessageScrollerItem>
              )}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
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
        <div className="editor-preview-controls">
          <div className="editor-preview-header">
            <span>Preview</span>
            <strong>{activeTake?.name ?? "Take"}</strong>
          </div>
          <div className="mb-3 flex gap-1">
            {preview.takes.map((take, index) => (
              <Button
                key={take.id}
                type="button"
                variant={
                  take.id === preview.activeTakeId ? "default" : "outline"
                }
                size="icon-sm"
                onClick={() =>
                  dispatch({ type: "SET_ACTIVE_TAKE", takeId: take.id })
                }
                aria-pressed={take.id === preview.activeTakeId}
                title={take.name}
                disabled={isBusy}
              >
                {String.fromCharCode(65 + index)}
              </Button>
            ))}
          </div>
          {activeTake?.description && (
            <p className="mb-2 text-xs text-muted-foreground">
              {activeTake.description}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              onClick={applyPreview}
              disabled={isBusy}
            >
              <Check size={14} />
              Apply
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={rejectPreview}
              disabled={isBusy}
            >
              <X size={14} />
              Reject
            </Button>
          </div>
        </div>
      )}

      <form
        className="editor-composer-form"
        onSubmit={(e) => {
          e.preventDefault();
          handleSend(prompt);
        }}
      >
        <div className="editor-composer-scope-chips">
          {contextRefs.length === 0 && !audioTarget && (
            <Badge variant="secondary" className="editor-composer-chip">
              Full project
            </Badge>
          )}
          {contextRefs.map((ref) => {
            const mediaKind = contextChipMediaKind(ref);
            return (
              <Badge
                key={chatContextRefKey(ref)}
                variant="outline"
                className="editor-composer-chip gap-1 pr-1"
                data-context-kind={mediaKind ?? undefined}
              >
                <span>{formatContextRefLabel(ref)}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="size-4 shrink-0"
                  onClick={() => dismissContextRef(ref)}
                  aria-label={`Remove ${formatContextRefLabel(ref)} from context`}
                >
                  <X size={10} />
                </Button>
              </Badge>
            );
          })}
          {audioTarget && audioTrack && (
            <Badge
              variant="outline"
              className="editor-composer-chip gap-1 pr-1"
              data-context-kind="audio"
            >
              <span>
                Audio → {audioTrack.name} ·{" "}
                {formatBarRange(
                  audioTarget.barRange.startBar,
                  audioTarget.barRange.endBar,
                )}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="size-4 shrink-0"
                onClick={onAudioTargetClear}
                aria-label="Clear audio generation target"
              >
                <X size={10} />
              </Button>
            </Badge>
          )}
        </div>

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
    </aside>
  );
}
