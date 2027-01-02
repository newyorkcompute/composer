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
import { messagePictures } from "@composer/assistant/chat-pictures";
import type { AgentContextRef } from "@composer/assistant/chat-request";
import { readSummaryPart } from "@composer/assistant/chat-summary";
import type { SessionCost } from "../../../shared/session-cost";
import { pastedChatFiles, type ChatFiles, type ChatFilesKind } from "@/lib/agent/chat-files";
import type { ChatRequest } from "@/lib/agent/chat-request";
import { messageText, requestClipId } from "@/lib/agent/chat-retry";
import { needsApproval, needsSplice, readToolStep } from "@/lib/agent/tool-parts";
import { writtenClipIds } from "@/lib/agent/written-part";
import type { Track } from "@composer/song";
import { AGENT_AVAILABILITY_MESSAGE_ID } from "./AgentAvailabilityBanner";
import { ChatConnectSplice } from "./ChatConnectSplice";
import { ChatMarkdown } from "./ChatMarkdown";
import { ChatMessageActions } from "./ChatMessageActions";
import { ChatReplyPlayer } from "./ChatReplyPlayer";
import { ChatReplyVersions } from "./ChatReplyVersions";
import { ChatRestoreTrack } from "./ChatRestoreTrack";
import { ChatSummaryLine } from "./ChatSummaryLine";
import { ChatToolStep } from "./ChatToolStep";
import { ChatContextChips } from "./ChatContextChips";
import { ChatAttachedAudio } from "./ChatAttachedAudio";
import { ChatAttachMenu } from "./ChatAttachMenu";
import { ChatHumBar } from "./ChatHumBar";
import { DraftPictureList, SentPictures } from "./ChatPictures";
import { DictateButton, DictationBar } from "./ChatDictation";
import type { ReplyTrackRestores } from "@/hooks/useChatPanelViewModel";
import type { Dictation } from "@/hooks/useDictation";
import type { ClipAttachment } from "@/hooks/useClipAttachment";
import type { DraftPictures } from "@/hooks/useDraftPictures";
import { CreditsButton } from "./CreditsButton";
import { SessionCostButton } from "./SessionCostButton";

export function AssistantMessageParts({
  message,
  isLast = false,
  isStreaming = false,
  onRetry,
  onApprove,
  onSpliceConnected,
  trackRestores,
  versionsOfClipId,
  onTryAnother,
  isSongBusy = false,
}: {
  message: UIMessage;
  isLast?: boolean;
  isStreaming?: boolean;
  onRetry?: () => void;
  /** Says yes to what the message asks before it uses a Splice credit. */
  onApprove?: () => void;
  /** Goes on with what needed Splice. */
  onSpliceConnected?: () => void;
  trackRestores?: ReplyTrackRestores;
  /** The one clip it wrote, unless a later reply is about that too. */
  versionsOfClipId?: string;
  onTryAnother?: (request: ChatRequest) => void;
  /** Whether something other than the chat changes the song. */
  isSongBusy?: boolean;
}) {
  const clipIds = writtenClipIds(message);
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

        const summary = readSummaryPart(part);
        if (summary) return <ChatSummaryLine key={partKey} summary={summary} />;

        const step = readToolStep(part);
        return step && <ChatToolStep key={partKey} step={step} />;
      })}
      {onApprove && !isStreaming && needsApproval(message) && (
        <Button type="button" size="sm" className="self-start" onClick={onApprove}>
          Yes, go ahead
        </Button>
      )}
      {onSpliceConnected && !isStreaming && needsSplice(message) && (
        <ChatConnectSplice canContinue={!isSongBusy} onContinue={onSpliceConnected} />
      )}
      {!isStreaming && clipIds.length > 0 && (
        <ChatReplyPlayer clipIds={clipIds}>
          {versionsOfClipId && (
            <ChatReplyVersions
              clipId={versionsOfClipId}
              disabled={isSongBusy}
              onTryAnother={onTryAnother}
            />
          )}
        </ChatReplyPlayer>
      )}
      {!isStreaming && (
        <ChatMessageActions
          text={messageText(message)}
          alwaysVisible={isLast}
          onRetry={onRetry}
        >
          {trackRestores && <ChatRestoreTrack {...trackRestores} />}
        </ChatMessageActions>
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
  onEdit?: () => void;
  goBackDisabled?: boolean;
  /** Returns the song to how it was before this message. */
  onGoBack?: () => void;
}) {
  const text = messageText(message);
  const pictures = messagePictures(message);
  const clipId = requestClipId(message);
  if (!text && pictures.length === 0) return null;
  const actions = <ChatMessageActions text={text} disabled={disabled} onEdit={onEdit} />;

  return (
    <Message align="end">
      <MessageContent>
        <SentPictures pictures={pictures} />
        {clipId && <ChatAttachedAudio clipId={clipId} />}
        {text ? (
          // Beside the bubble, where hidden buttons leave no gap below it.
          <div className="flex w-full flex-row-reverse items-end gap-2">
            <Bubble variant="secondary" align="end">
              <BubbleContent>{text}</BubbleContent>
            </Bubble>
            {actions}
          </div>
        ) : (
          actions
        )}
        {onGoBack && (
          <div data-slot="message-footer">
            <Button
              type="button"
              variant="quiet"
              size="xs"
              disabled={goBackDisabled}
              onClick={onGoBack}
            >
              <Undo2 data-icon="inline-start" />
              Go back to before this
            </Button>
          </div>
        )}
      </MessageContent>
    </Message>
  );
}

interface ChatPanelComposerFormProps {
  promptRef?: Ref<HTMLTextAreaElement>;
  dictation: Dictation;
  prompt: string;
  draftPictures: DraftPictures;
  attachment: ClipAttachment;
  /** Whether something works on the song. */
  isSongBusy: boolean;
  /** The files for a message that are being dragged over the chat. */
  draggedFiles: ChatFilesKind | null;
  onPasteFiles: (files: ChatFiles) => void;
  /** The messages that wait for the reply being written. */
  queue: ReactNode;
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
  onSend: () => void;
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

function promptPlaceholder(
  draggedFiles: ChatFilesKind | null,
  attachedClipId: string | undefined,
): string {
  if (draggedFiles) return `Drop the ${draggedFiles === "audio" ? "audio" : "picture"} here…`;
  return attachedClipId ? "Say what to do with it…" : "Ask Composer anything…";
}

function SendButton({
  label,
  isBusy,
  hasDraft,
  disabled,
}: {
  label: string;
  isBusy: boolean;
  hasDraft: boolean;
  disabled: boolean;
}) {
  if (isBusy && !hasDraft) return null;
  return (
    <Button
      type="submit"
      size="icon-sm"
      disabled={!hasDraft || disabled}
      aria-label={label}
    >
      <ArrowUp size={14} />
    </Button>
  );
}

export function ChatPanelComposerForm({
  promptRef,
  dictation,
  prompt,
  draftPictures,
  attachment,
  isSongBusy,
  draggedFiles,
  onPasteFiles,
  queue,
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
  const isDictating = dictation.status !== "idle" && dictation.status !== "starting";
  const isAttaching = attachment.status !== "idle";
  // While dictating or humming, what is still to come belongs to this message.
  const submit = () => {
    if (isDictating) dictation.send();
    else if (isAttaching) attachment.finish();
    else onSend();
  };
  const sendLabel = isBusy ? "Send after this reply" : "Send message";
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

  const hasDraft = prompt.trim() !== "" || draftPictures.pictures.length > 0;

  return (
    <form
      className="editor-composer-form"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {queue}
      <ChatContextChips
        contextRefs={contextRefs}
        hasAttachedAudio={Boolean(attachment.clipId)}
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

      <div className="editor-composer-box" data-drop-target={draggedFiles ? true : undefined}>
        <DraftPictureList
          pictures={draftPictures.pictures}
          onRemove={(picture) => draftPictures.remove([picture])}
        />
        {attachment.clipId && (
          <div className="px-2.5 pt-2.5">
            <ChatAttachedAudio clipId={attachment.clipId} onRemove={attachment.remove} />
          </div>
        )}
        <Textarea
          ref={promptRef}
          value={prompt}
          onChange={(event) => onPromptChange(event.target.value)}
          placeholder={promptPlaceholder(draggedFiles, attachment.clipId)}
          bare
          className="min-h-10 max-h-40 resize-none"
          rows={1}
          aria-label="Composer prompt"
          aria-describedby={
            agentSendBlocked ? AGENT_AVAILABILITY_MESSAGE_ID : undefined
          }
          // Kept open while the assistant works, to write what comes next.
          disabled={agentSendBlocked}
          onPaste={(event) => {
            const files = pastedChatFiles(event.clipboardData);
            if (!files) return;
            event.preventDefault();
            onPasteFiles(files);
          }}
          onKeyDown={(event) => {
            // In Japanese, Chinese and Korean, this Enter only confirms the word.
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              submit();
            }
          }}
        />
        {isDictating ? (
          <DictationBar dictation={dictation} sendLabel={sendLabel}>
            {stopButton}
          </DictationBar>
        ) : isAttaching ? (
          <ChatHumBar attachment={attachment}>{stopButton}</ChatHumBar>
        ) : (
          <div className="editor-composer-bar">
            <div className="flex min-w-0 flex-1 items-end gap-1">
              <ChatAttachMenu
                disabled={agentSendBlocked}
                audioDisabled={isBusy || isSongBusy || dictation.status === "starting"}
                onPictures={(files) => void draftPictures.addFiles(files)}
                onHum={attachment.record}
                onAudioFile={attachment.attachFile}
              />
              {modelPicker}
            </div>
            <div className="flex shrink-0 items-end gap-1">
              {credits === undefined ? (
                <SessionCostButton cost={cost} />
              ) : (
                <CreditsButton credits={credits} />
              )}
              <DictateButton dictation={dictation} disabled={agentSendBlocked} />
              {stopButton}
              <SendButton
                label={sendLabel}
                isBusy={isBusy}
                hasDraft={hasDraft}
                disabled={draftPictures.isReading || agentSendBlocked}
              />
            </div>
          </div>
        )}
      </div>
    </form>
  );
}
