"use client";

import type { ReactNode, Ref } from "react";
import type { UIMessage } from "ai";
import { ArrowUp, Check, Square } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Message, MessageContent, MessageGroup } from "@/components/ui/message";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { AudioInpaintTarget } from "@/lib/music/audio-inpaint-preview";
import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import type { AudioStemSeparationTarget } from "@/lib/music/audio-stem-separation-preview";
import type { AgentContextRef } from "../../../shared/agent-chat";
import { isToolRunning, toolNameOfPart } from "@/lib/agent/tool-parts";
import type { Track } from "@/lib/project";
import { AGENT_AVAILABILITY_MESSAGE_ID } from "./AgentAvailabilityBanner";
import { ChatMarkdown } from "./ChatMarkdown";
import { ToolElapsedTime } from "./ToolElapsedTime";
import { ChatContextChips } from "./ChatContextChips";
import { ChatMusicProviderPicker } from "./ChatMusicProviderPicker";

const TOOL_LABELS: Record<string, string> = {
  getProjectOverview: "Reading project",
  getMidiNotes: "Reading MIDI",
  editNotes: "Editing notes",
  writeMidi: "Writing MIDI",
  // Tools that older saved chats used.
  generateMidiChords: "Writing MIDI chords",
  generateMidiBass: "Writing MIDI bass",
  generateMidiDrums: "Writing MIDI drums",
  generateMidiMelody: "Writing a MIDI melody",
  generateMidiDropPack: "Writing a MIDI drop pack",
  generateChords: "Writing MIDI chords",
  generateBass: "Writing MIDI bass",
  generateDrums: "Writing MIDI drums",
  generateMelodyContinuation: "Writing a MIDI melody",
  generateDropPack: "Writing a MIDI drop pack",
  generateAudio: "Composing audio",
  draftCompositionPlan: "Drafting composition plan",
  generateAudioFromPlan: "Composing full arrangement",
  inpaintAudioSelection: "Regenerating audio selection",
  generateAudioWithReference: "Generating audio with reference conditioning",
  listenToAudio: "Listening",
  addLayer: "Writing a layer that fits",
  switchTake: "Switching takes",
  separateAudioStems: "Separating audio stems",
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
  mixTracks: "Adjusting the mix",
  groupTracks: "Grouping tracks",
  addSharedEffect: "Adding a shared effect",
  removeGroupOrEffect: "Adjusting the mix",
  addSection: "Editing sections",
  updateSection: "Editing sections",
  removeSection: "Editing sections",
  setTempo: "Setting tempo",
  setKey: "Setting key",
  setScale: "Setting scale",
};

function ToolMarker({
  part,
  partKey,
}: {
  part: UIMessage["parts"][number];
  partKey: string;
}) {
  const toolName = toolNameOfPart(part);
  if (!toolName || !("state" in part)) return null;

  const label = TOOL_LABELS[toolName] ?? toolName;
  const state = part.state as string;
  const isInProgress = isToolRunning(part);
  const isDone = state === "output-available";
  const isError = state === "output-error";
  const errorText = isError && "errorText" in part ? part.errorText : undefined;

  return (
    <Marker key={partKey} caption>
      {isDone && (
        <MarkerIcon>
          <Check className="size-3.5 text-muted-foreground" />
        </MarkerIcon>
      )}
      <MarkerContent shimmer={isInProgress} tone={isError ? "destructive" : undefined}>
        {isError && errorText ? `${label}: ${errorText}` : label}
      </MarkerContent>
      {isInProgress && <ToolElapsedTime toolName={toolName} />}
    </Marker>
  );
}

export function AssistantMessageParts({ message }: { message: UIMessage }) {
  return (
    <MessageGroup spacing="tight">
      {message.parts.map((part, index) => {
        const partKey = `${message.id}-${index}`;

        if (part.type === "text") {
          if (!part.text) return null;
          return <ChatMarkdown key={partKey}>{part.text}</ChatMarkdown>;
        }

        if (part.type === "reasoning" || part.type === "step-start") {
          return null;
        }

        if (toolNameOfPart(part)) {
          return <ToolMarker key={partKey} part={part} partKey={partKey} />;
        }

        return null;
      })}
    </MessageGroup>
  );
}

export function UserMessageBubble({ message }: { message: UIMessage }) {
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

interface ChatPanelComposerFormProps {
  promptRef?: Ref<HTMLTextAreaElement>;
  prompt: string;
  inputDisabled: boolean;
  agentSendBlocked: boolean;
  isBusy: boolean;
  contextRefs: readonly AgentContextRef[];
  audioTarget: AudioGenerationTarget | null;
  audioInpaintTarget?: AudioInpaintTarget | null;
  audioReferenceConditioningTarget?: AudioReferenceConditioningTarget | null;
  audioStemSeparationTarget?: AudioStemSeparationTarget | null;
  audioTrack: Track | null | undefined;
  tracks: readonly Track[];
  referenceConditioningClipName?: string;
  stemSeparationClipName?: string;
  onPromptChange: (value: string) => void;
  onSend: (text: string) => void;
  onStop: () => void;
  onDismissContextRef: (ref: AgentContextRef) => void;
  onAudioTargetClear: () => void;
  onAudioInpaintTargetClear: () => void;
  onAudioReferenceConditioningTargetClear: () => void;
  onAudioStemSeparationTargetClear: () => void;
  onOpenSettings?: () => void;
  modelPicker?: ReactNode;
}

export function ChatPanelComposerForm({
  promptRef,
  prompt,
  inputDisabled,
  agentSendBlocked,
  isBusy,
  contextRefs,
  audioTarget,
  audioInpaintTarget,
  audioReferenceConditioningTarget,
  audioStemSeparationTarget,
  audioTrack,
  tracks,
  referenceConditioningClipName,
  stemSeparationClipName,
  onPromptChange,
  onSend,
  onStop,
  onDismissContextRef,
  onAudioTargetClear,
  onAudioInpaintTargetClear,
  onAudioReferenceConditioningTargetClear,
  onAudioStemSeparationTargetClear,
  onOpenSettings,
  modelPicker,
}: ChatPanelComposerFormProps) {
  return (
    <form
      className="editor-composer-form"
      onSubmit={(event) => {
        event.preventDefault();
        onSend(prompt);
      }}
    >
      <ChatContextChips
        contextRefs={contextRefs}
        audioTarget={audioTarget}
        audioInpaintTarget={audioInpaintTarget}
        audioReferenceConditioningTarget={audioReferenceConditioningTarget}
        audioStemSeparationTarget={audioStemSeparationTarget}
        audioTrack={audioTrack}
        tracks={tracks}
        referenceConditioningClipName={referenceConditioningClipName}
        stemSeparationClipName={stemSeparationClipName}
        onDismissContextRef={onDismissContextRef}
        onAudioTargetClear={onAudioTargetClear}
        onAudioInpaintTargetClear={onAudioInpaintTargetClear}
        onAudioReferenceConditioningTargetClear={
          onAudioReferenceConditioningTargetClear
        }
        onAudioStemSeparationTargetClear={onAudioStemSeparationTargetClear}
      />

      <div className="relative">
        <Textarea
          ref={promptRef}
          value={prompt}
          onChange={(event) => onPromptChange(event.target.value)}
          placeholder="Ask Composer anything…"
          composer
          className="min-h-10 max-h-40 resize-none"
          rows={1}
          aria-label="Composer prompt"
          aria-describedby={
            agentSendBlocked ? AGENT_AVAILABILITY_MESSAGE_ID : undefined
          }
          disabled={inputDisabled}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              onSend(prompt);
            }
          }}
        />
        {isBusy ? (
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="absolute end-1.5 bottom-1.5"
            onClick={onStop}
            aria-label="Stop generation"
          >
            <Square size={14} />
          </Button>
        ) : (
          <Button
            type="submit"
            size="icon-sm"
            className="absolute end-1.5 bottom-1.5"
            disabled={!prompt.trim() || inputDisabled}
            aria-label="Send message"
          >
            <ArrowUp size={14} />
          </Button>
        )}
      </div>
      <div className="editor-composer-providers">
        {modelPicker}
        <ChatMusicProviderPicker onOpenSettings={onOpenSettings} />
      </div>
    </form>
  );
}
