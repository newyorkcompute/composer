"use client";

import type { ReactNode, Ref } from "react";
import type { UIMessage } from "ai";
import { ArrowUp, Square, Undo2 } from "lucide-react";

import { Button } from "@composer/ui/components/button";
import { Textarea } from "@composer/ui/components/textarea";
import { Message, MessageContent, MessageGroup } from "@/components/ui/message";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { AudioInpaintTarget } from "@/lib/music/audio-inpaint-preview";
import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import type { AgentContextRef } from "@composer/assistant/chat-request";
import type { SessionCost } from "../../../shared/session-cost";
import { messageText } from "@/lib/agent/chat-retry";
import { needsApproval, readToolStep } from "@/lib/agent/tool-parts";
import type { Track } from "@composer/song";
import { AGENT_AVAILABILITY_MESSAGE_ID } from "./AgentAvailabilityBanner";
import { ChatMarkdown } from "./ChatMarkdown";
import { ChatMessageActions } from "./ChatMessageActions";
import { ChatToolStep } from "./ChatToolStep";
import { ChatContextChips } from "./ChatContextChips";
import { DictateButton, DictationBar } from "./ChatDictation";
import type { Dictation } from "@/hooks/useDictation";
import { CreditsButton } from "./CreditsButton";
import { SessionCostButton } from "./SessionCostButton";

export function AssistantMessageParts({
  message,
  isLast = false,
  isStreaming = false,
  onRetry,
  onApprove,
}: {
  message: UIMessage;
  isLast?: boolean;
  isStreaming?: boolean;
  onRetry?: () => void;
  /** Says yes to what the message asks before it uploads or spends anything. */
  onApprove?: () => void;
}) {
  return (
    <MessageGroup spacing="tight" className="group/message">
      {message.parts.map((part, index) => {
        const partKey = `${message.id}-${index}`;

        if (part.type === "text") {
          if (!part.text) return null;
          return (
            <ChatMarkdown key={partKey} isStreaming={isStreaming && part.state !== "done"}>
              {part.text}
            </ChatMarkdown>
          );
        }

        if (part.type === "reasoning" || part.type === "step-start") {
          return null;
        }

        const step = readToolStep(part);
        return step && <ChatToolStep key={partKey} step={step} />;
      })}
      {onApprove && !isStreaming && needsApproval(message) && (
        <Button type="button" size="sm" className="self-start" onClick={onApprove}>
          Yes, go ahead
        </Button>
      )}
      {!isStreaming && (
        <ChatMessageActions
          text={messageText(message)}
          alwaysVisible={isLast}
          onRetry={onRetry}
        />
      )}
    </MessageGroup>
  );
}

export function UserMessageBubble({
  message,
  disabled,
  onEdit,
  goBackDisabled,
  onGoBack,
}: {
  message: UIMessage;
  disabled?: boolean;
  onEdit?: (text: string) => void;
  goBackDisabled?: boolean;
  /** Returns the song to how it was before this message. */
  onGoBack?: (text: string) => void;
}) {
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
        <div data-slot="message-footer" className="flex items-center gap-2">
          <ChatMessageActions text={text} disabled={disabled} onEdit={onEdit} />
          {onGoBack && (
            <Button
              type="button"
              variant="quiet"
              size="xs"
              disabled={goBackDisabled}
              onClick={() => onGoBack(text)}
            >
              <Undo2 data-icon="inline-start" />
              Go back to before this
            </Button>
          )}
        </div>
      </MessageContent>
    </Message>
  );
}

interface ChatPanelComposerFormProps {
  promptRef?: Ref<HTMLTextAreaElement>;
  dictation: Dictation;
  prompt: string;
  inputDisabled: boolean;
  agentSendBlocked: boolean;
  isBusy: boolean;
  contextRefs: readonly AgentContextRef[];
  audioTarget: AudioGenerationTarget | null;
  audioInpaintTarget?: AudioInpaintTarget | null;
  audioReferenceConditioningTarget?: AudioReferenceConditioningTarget | null;
  audioTrack: Track | null | undefined;
  tracks: readonly Track[];
  referenceConditioningClipName?: string;
  onPromptChange: (value: string) => void;
  onSend: (text: string) => void;
  onStop: () => void;
  onDismissContextRef: (ref: AgentContextRef) => void;
  onAudioTargetClear: () => void;
  onAudioInpaintTargetClear: () => void;
  onAudioReferenceConditioningTargetClear: () => void;
  modelPicker?: ReactNode;
  cost: SessionCost;
  /** What is left, or undefined when the user's own keys pay. */
  credits?: number | null;
}

export function ChatPanelComposerForm({
  promptRef,
  dictation,
  prompt,
  inputDisabled,
  agentSendBlocked,
  isBusy,
  contextRefs,
  audioTarget,
  audioInpaintTarget,
  audioReferenceConditioningTarget,
  audioTrack,
  tracks,
  referenceConditioningClipName,
  onPromptChange,
  onSend,
  onStop,
  onDismissContextRef,
  onAudioTargetClear,
  onAudioInpaintTargetClear,
  onAudioReferenceConditioningTargetClear,
  modelPicker,
  cost,
  credits,
}: ChatPanelComposerFormProps) {
  const isDictating =
    dictation.status === "listening" || dictation.status === "transcribing";
  // While dictating, the words still to come belong to this message.
  const submit = () => (isDictating ? dictation.finish() : onSend(prompt));
  const stopButton = isBusy && (
    <Button
      type="button"
      variant="outline"
      size="icon-sm"
      onClick={onStop}
      aria-label="Stop generation"
    >
      <Square size={14} />
    </Button>
  );

  return (
    <form
      className="editor-composer-form"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <ChatContextChips
        contextRefs={contextRefs}
        audioTarget={audioTarget}
        audioInpaintTarget={audioInpaintTarget}
        audioReferenceConditioningTarget={audioReferenceConditioningTarget}
        audioTrack={audioTrack}
        tracks={tracks}
        referenceConditioningClipName={referenceConditioningClipName}
        onDismissContextRef={onDismissContextRef}
        onAudioTargetClear={onAudioTargetClear}
        onAudioInpaintTargetClear={onAudioInpaintTargetClear}
        onAudioReferenceConditioningTargetClear={
          onAudioReferenceConditioningTargetClear
        }
      />

      <div className="editor-composer-box">
        <Textarea
          ref={promptRef}
          value={prompt}
          onChange={(event) => onPromptChange(event.target.value)}
          placeholder="Ask Composer anything…"
          bare
          className="min-h-10 max-h-40 resize-none"
          rows={1}
          aria-label="Composer prompt"
          aria-describedby={
            agentSendBlocked ? AGENT_AVAILABILITY_MESSAGE_ID : undefined
          }
          // Kept open while the assistant works, to write what comes next.
          disabled={agentSendBlocked}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              submit();
            }
          }}
        />
        {isDictating ? (
          <DictationBar dictation={dictation}>{stopButton}</DictationBar>
        ) : (
          <div className="editor-composer-bar">
            {modelPicker}
            <div className="ms-auto flex shrink-0 items-end gap-1">
              {credits === undefined ? (
                <SessionCostButton cost={cost} />
              ) : (
                <CreditsButton credits={credits} />
              )}
              <DictateButton dictation={dictation} disabled={agentSendBlocked} />
              {stopButton || (
                <Button
                  type="submit"
                  size="icon-sm"
                  disabled={!prompt.trim() || inputDisabled}
                  aria-label="Send message"
                >
                  <ArrowUp size={14} />
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </form>
  );
}
