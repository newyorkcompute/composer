"use client";

import { useCallback, useEffect, useState } from "react";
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
  addSection: "Editing sections",
  updateSection: "Editing sections",
  removeSection: "Editing sections",
  setTempo: "Setting tempo",
  setKey: "Setting key",
  setScale: "Setting scale",
};

export interface ChatPanelProps {
  hidden?: boolean;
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

function buildContextRefs(
  audioTarget: AudioGenerationTarget | null,
  tracks: ReadonlyArray<{ id: string; name: string }>,
): AgentContextRef[] | undefined {
  if (!audioTarget) return undefined;
  const track = tracks.find((t) => t.id === audioTarget.trackId);
  if (!track) return undefined;
  return [
    {
      kind: "track",
      trackId: audioTarget.trackId,
      name: track.name,
      trackKind: "audio",
    },
    {
      kind: "barRange",
      startBar: audioTarget.barRange.startBar,
      endBar: audioTarget.barRange.endBar,
    },
  ];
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
  hidden,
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

  useEffect(() => {
    const mediaQuery = window.matchMedia(`(max-width: ${layoutBreakpoint}px)`);
    const updateLayout = () => setIsNarrowLayout(mediaQuery.matches);
    updateLayout();
    mediaQuery.addEventListener("change", updateLayout);
    return () => mediaQuery.removeEventListener("change", updateLayout);
  }, [layoutBreakpoint]);

  const barRange = store.committed.selection.barRange;
  const scopeLabel = barRange
    ? formatBarRange(barRange.startBar, barRange.endBar)
    : "Full project";

  const selectedTracks = store.committed.selection.trackIds.flatMap((id) => {
    const track = store.committed.tracks.find((t) => t.id === id);
    return track ? [{ id, name: track.name }] : [];
  });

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

      const contextRefs = buildContextRefs(
        audioTarget,
        store.committed.tracks,
      );
      sendChatMessage(trimmed, contextRefs);
      setPrompt("");
    },
    [audioTarget, isBusy, sendChatMessage, store.committed.tracks],
  );

  return (
    <aside
      className="editor-composer"
      aria-label="Composer assistant"
      hidden={hidden}
      inert={hidden ? true : undefined}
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
                    Describe what you want to hear…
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
          <Badge variant="secondary" className="editor-composer-chip">
            {scopeLabel}
          </Badge>
          {selectedTracks.map((track) => (
            <Badge
              key={track.id}
              variant="outline"
              className="editor-composer-chip"
            >
              {track.name}
            </Badge>
          ))}
          {audioTarget && audioTrack && (
            <Badge variant="default" className="editor-composer-chip gap-1 pr-1">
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
