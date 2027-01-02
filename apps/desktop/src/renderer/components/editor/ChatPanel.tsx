"use client";

import {
  memo,
  useEffect,
  useEffectEvent,
  useRef,
  useSyncExternalStore,
  type RefObject,
} from "react";
import type { UIMessage } from "ai";
import {
  MessageScroller,
  MessageScrollerProvider,
} from "@/components/ui/message-scroller";
import type { MoveCycleWithBars } from "@/hooks/useCycleWithSong";
import { useChatPanelViewModel } from "@/hooks/useChatPanelViewModel";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { AudioInpaintTarget } from "@/lib/music/audio-inpaint-preview";
import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import { messagePictures } from "@composer/assistant/chat-pictures";
import type { ChatRequest } from "@/lib/agent/chat-request";
import { messageText, requestClipId } from "@/lib/agent/chat-retry";
import { newestReplyClips } from "@/lib/agent/written-part";
import { getCredits, subscribeCredits } from "@/hooks/credits";
import { useAgentAvailability } from "@/hooks/useAgentAvailability";
import type { QueuedMessage } from "@/hooks/useMessageQueue";
import { useClipAttachment } from "@/hooks/useClipAttachment";
import { useDictation } from "@/hooks/useDictation";
import { useChatFileDrop } from "@/hooks/useChatFileDrop";
import { measureTypedText, type TypedText } from "@/lib/ui/send-motion";
import { canDictate } from "../../../shared/dictation";
import { AgentAvailabilityBanner } from "./AgentAvailabilityBanner";
import { ChatErrorBar } from "./ChatErrorBar";
import { ChatHeader } from "./ChatHeader";
import { ChatMessageLog } from "./ChatMessageLog";
import { ChatOutsideNote } from "./ChatOutsideNote";
import { ChatQueue } from "./ChatQueue";
import { ChatReplyStatus } from "./ChatReplyStatus";
import { ChatSetup } from "./ChatSetup";
import { ChatUndoneCard } from "./ChatUndoneCard";
import { ModelPicker } from "./ModelPicker";
import { MusicGenerationProgressMarker } from "./MusicGenerationProgress";
import {
  AssistantMessageParts,
  ChatPanelComposerForm,
  UserMessageBubble,
} from "./ChatPanelParts";
import { ChatPanelPlanSections } from "./ChatPanelPlanSections";

export interface ChatPanelProps {
  /** The panel stays mounted while it is hidden. */
  isOpen?: boolean;
  onClose?: () => void;
  /** Set when the user chose "Generate audio here" on a track lane. */
  audioTarget: AudioGenerationTarget | null;
  /** Set when the user chose "Regenerate selection" on an audio clip. */
  audioInpaintTarget?: AudioInpaintTarget | null;
  audioReferenceConditioningTarget?: AudioReferenceConditioningTarget | null;
  onAudioTargetClear: () => void;
  onAudioInpaintTargetClear: () => void;
  onAudioReferenceConditioningTargetClear: () => void;
  /** A message another panel wants sent. */
  chatRequest?: ChatRequest | null;
  onChatRequestHandled?: () => void;
  planOpenRequest?: import("@/hooks/useCompositionPlanEditorState").ExternalPlanOpenRequest | null;
  onPlanOpenRequestHandled?: () => void;
  moveCycleWithBars?: MoveCycleWithBars;
  onOpenSettings?: () => void;
  agentAvailabilityRefreshToken?: number;
}

const addWords = (typed: string, spoken: string) =>
  typed.trim() ? `${typed.trimEnd()} ${spoken}` : spoken;

/** For a button that goes away once it is pressed. */
const thenFocus = (box: RefObject<HTMLElement | null>, action: (() => void) | undefined) =>
  action &&
  (() => {
    action();
    box.current?.focus();
  });

/** Memoized so that zooming the arrangement does not redraw it. */
export const ChatPanel = memo(function ChatPanel({
  isOpen = true,
  onClose,
  audioTarget,
  audioInpaintTarget,
  audioReferenceConditioningTarget,
  onAudioTargetClear,
  onAudioInpaintTargetClear,
  onAudioReferenceConditioningTargetClear,
  chatRequest,
  onChatRequestHandled,
  planOpenRequest,
  onPlanOpenRequestHandled,
  moveCycleWithBars,
  onOpenSettings,
  agentAvailabilityRefreshToken = 0,
}: ChatPanelProps) {
  const credits = useSyncExternalStore(subscribeCredits, getCredits);
  const payment = credits?.payment;
  const { availability, agentStatus, selectError, refresh, selectModel } =
    useAgentAvailability(`${agentAvailabilityRefreshToken} ${payment}`);
  const agentSendBlocked = availability.status !== "configured";
  const viewModel = useChatPanelViewModel({
    isSendBlocked: agentSendBlocked,
    audioTarget,
    audioInpaintTarget,
    audioReferenceConditioningTarget,
    onAudioTargetClear,
    onAudioInpaintTargetClear,
    onAudioReferenceConditioningTargetClear,
    planOpenRequest,
    onPlanOpenRequestHandled,
    moveCycleWithBars,
  });

  // A reply that is still being written keeps its Stop button.
  const needsSetup = availability.status === "not-set-up" && !viewModel.isBusy;
  const inputDisabled = viewModel.controlsDisabled || agentSendBlocked;

  const promptRef = useRef<HTMLTextAreaElement>(null);
  const typedTextRef = useRef<TypedText | null>(null);
  const { draftPictures } = viewModel;
  /** Until it can go out, a message stays in the box. */
  const submit = (text: string) => {
    if (agentSendBlocked || draftPictures.isReading) {
      viewModel.setPrompt(text);
      return;
    }
    typedTextRef.current = measureTypedText(promptRef.current, text);
    viewModel.handleSend(text, draftPictures.pictures, viewModel.draftClipId);
  };

  const handleChatRequest = useEffectEvent(({ text, isDraft, clipId }: ChatRequest) => {
    const typed = viewModel.prompt;
    const canSend = !agentSendBlocked && !isDraft;
    if (canSend) viewModel.handleSend(text, [], clipId);
    // Never lose what the user was typing.
    if (!canSend || typed) viewModel.setPrompt(typed || text);
    // Audio that is attached stays, unless the text is about another clip.
    if (!canSend && !typed && clipId) viewModel.setDraftClipId(clipId);
    if (isDraft) promptRef.current?.focus();
    onChatRequestHandled?.();
  });
  const lastMessage = viewModel.messages.at(-1);
  const replyClips = newestReplyClips(viewModel.messages);
  const handleRetry = agentSendBlocked ? undefined : viewModel.handleRetry;
  const answer = (text: string, clipId?: string) => {
    const typed = viewModel.prompt;
    viewModel.handleSend(text, [], clipId);
    // Never lose what the user was typing.
    viewModel.setPrompt(typed);
  };
  const putTextBack = (text: string, clipId: string | undefined) => {
    // Never lose what the user was typing.
    const typed = viewModel.prompt.trim();
    if (!typed.includes(text)) {
      viewModel.setPrompt(typed ? `${typed}\n${text}` : text);
    }
    if (clipId) viewModel.setDraftClipId(clipId);
    promptRef.current?.focus();
  };
  const suggestedRef = useRef({ typed: "", prompt: "" });
  const handleSuggestion = (text: string) => {
    // Another one takes the place of the last, unless the user has changed the text since.
    const { typed, prompt: suggested } = suggestedRef.current;
    const kept = viewModel.prompt === suggested ? typed : viewModel.prompt.trim();
    const prompt = kept.includes(text) ? kept : kept ? `${kept}\n${text}` : text;
    viewModel.setPrompt(prompt);
    suggestedRef.current = { typed: kept, prompt };
    promptRef.current?.focus();
  };
  const handleEdit = (message: UIMessage) => {
    draftPictures.restore(messagePictures(message));
    putTextBack(messageText(message), requestClipId(message));
  };
  const handleEditQueued = ({ id, text, pictures, clipId }: QueuedMessage) => {
    if (!draftPictures.restoreAll(pictures)) return;
    viewModel.queue.remove(id);
    putTextBack(text, clipId);
  };
  const isBoxShown = isOpen && !needsSetup;
  const attachment = useClipAttachment({
    isBoxShown,
    draftClipId: viewModel.draftClipId,
    draftClipNewTrackId: viewModel.draftClipNewTrackId,
    setDraftClipId: viewModel.setDraftClipId,
    isSongBusy: viewModel.isWorking,
    promptRef,
  });
  const dictation = useDictation({
    isAvailable: agentStatus != null && canDictate(agentStatus),
    isBoxShown,
    names: viewModel.store.committed.tracks.map(({ name }) => name),
    songKey: viewModel.persistenceKey,
    onText: (spoken, isSent) => {
      const text = addWords(viewModel.prompt, spoken);
      // Audio that is still being added belongs to this message.
      if (isSent && attachment.status === "idle") submit(text);
      else viewModel.setPrompt(text);
      promptRef.current?.focus();
    },
  });
  const { draggedFiles, dropHandlers, takeFiles } = useChatFileDrop({
    onPictures: (files) => void draftPictures.addFiles(files),
    onAudioFile: attachment.attachFile,
    promptRef,
  });
  const { undone } = viewModel;
  const handleGoBack = async (message: UIMessage) => {
    if (await viewModel.goBackTo(message.id)) handleEdit(message);
  };
  const handleBringBack = async (request: UIMessage) => {
    if (!(await viewModel.bringBackUndone())) return;
    const pictures = messagePictures(request);
    const isUnchanged =
      viewModel.prompt.trim() === messageText(request) &&
      draftPictures.pictures.map(({ url }) => url).join() === pictures.map(({ url }) => url).join();
    if (!isUnchanged) return;
    viewModel.setPrompt("");
    draftPictures.remove(pictures);
  };
  const handleStartFresh = thenFocus(promptRef, viewModel.startFresh);
  const handleUndoFreshStart = thenFocus(promptRef, viewModel.undoFreshStart);
  const hasLog = viewModel.messages.length > 0 || Boolean(undone);
  const isAgentLoading = availability.status === "loading";
  useEffect(() => {
    if (chatRequest && !isAgentLoading) handleChatRequest(chatRequest);
  }, [chatRequest, isAgentLoading]);

  return (
    <div
      className="editor-chat-panel"
      aria-label="Composer assistant"
      {...(needsSetup ? undefined : dropHandlers)}
    >
      <ChatHeader
        isBusy={viewModel.isBusy}
        // Without a message box, there is nothing to start.
        canStart={!needsSetup}
        onStartFresh={handleStartFresh}
        onClose={onClose}
      />
      {(hasLog || !needsSetup) && (
        <MessageScrollerProvider autoScroll scrollPreviousItemPeek={0}>
          <MessageScroller composer>
            <ChatMessageLog
              messages={viewModel.messages}
              chatEndIds={viewModel.chatEndIds}
              onUndoFreshStart={handleUndoFreshStart}
              canAsk={!needsSetup}
              song={viewModel.store.committed}
              isBusy={viewModel.isBusy}
              showThinking={viewModel.showThinking}
              typedText={typedTextRef}
              onSuggestionSelect={handleSuggestion}
              footer={
                undone && (
                  <ChatUndoneCard
                    undone={undone}
                    disabled={!viewModel.canRestoreSong}
                    onBringBack={(request) => void handleBringBack(request)}
                  />
                )
              }
              renderUserMessage={(message) => (
                <UserMessageBubble
                  message={message}
                  disabled={inputDisabled}
                  // There is no message box to edit it in.
                  onEdit={needsSetup ? undefined : () => handleEdit(message)}
                  goBackDisabled={!viewModel.canRestoreSong}
                  onGoBack={
                    viewModel.canGoBackTo(message.id)
                      ? () => void handleGoBack(message)
                      : undefined
                  }
                />
              )}
              renderAssistantMessage={(message) => (
                <AssistantMessageParts
                  message={message}
                  isLast={message === lastMessage}
                  isStreaming={viewModel.isBusy && message === lastMessage}
                  onRetry={
                    message === viewModel.lastOwnMessage && !viewModel.error ? handleRetry : undefined
                  }
                  onApprove={
                    message === viewModel.lastOwnMessage && !inputDisabled
                      ? () => answer("Yes, go ahead")
                      : undefined
                  }
                  trackRestores={viewModel.trackRestoresOf(message)}
                  versionsOfClipId={replyClips.get(message.id)}
                  onTryAnother={
                    agentSendBlocked ? undefined : ({ text, clipId }) => answer(text, clipId)
                  }
                  isSongBusy={viewModel.controlsDisabled}
                  onSpliceConnected={
                    message === viewModel.lastOwnMessage && !agentSendBlocked
                      ? () => answer("Splice is connected, go on")
                      : undefined
                  }
                />
              )}
            />
            {viewModel.showMusicProgress ? (
              <div className="px-4 pb-2">
                <MusicGenerationProgressMarker />
              </div>
            ) : null}
          </MessageScroller>
        </MessageScrollerProvider>
      )}

      <ChatOutsideNote
        isShown={viewModel.hasOutsideMessages}
        onTrust={viewModel.trustOutsideMessages}
      />
      <ChatReplyStatus
        connection={viewModel.connection}
        error={viewModel.error}
        onRetry={agentSendBlocked ? undefined : viewModel.handleResume}
        onDismiss={viewModel.clearError}
      />
      <ChatErrorBar message={viewModel.restoreError} onDismiss={viewModel.clearRestoreError} />
      <ChatErrorBar
        message={dictation.error}
        onRetry={dictation.retry}
        onDismiss={dictation.clearError}
      />
      <ChatErrorBar message={attachment.error} onDismiss={attachment.clearError} />
      <ChatErrorBar message={draftPictures.error} onDismiss={draftPictures.clearError} />

      <ChatPanelPlanSections
        canOpenAvailableChatDraft={viewModel.canOpenAvailableChatDraft}
        planUnsupportedMessage={viewModel.planUnsupportedMessage}
        mountedPlanSource={viewModel.mountedPlanSource}
        persistenceKey={viewModel.persistenceKey}
        storeProject={viewModel.store.committed}
        projectGeneration={viewModel.projectGeneration}
        audioTarget={audioTarget}
        planToolDeps={viewModel.planToolDeps}
        isBusy={viewModel.isBusy}
        canUseLatestChatDraft={viewModel.canUseLatestChatDraft(
          viewModel.mountedPlanSource,
        )}
        onOpenAvailableChatDraft={viewModel.handleOpenAvailableChatDraft}
        onDismissUnsupportedMessage={viewModel.handleDismissUnsupportedMessage}
        onClosePlanEditor={viewModel.handleClosePlanEditor}
        onUseLatestChatDraft={viewModel.handleUseLatestChatDraft}
      />

      <AgentAvailabilityBanner
        availability={availability}
        refresh={refresh}
        onOpenSettings={onOpenSettings}
      />

      {needsSetup ? (
        <ChatSetup
          isBelowLog={hasLog}
          queue={<ChatQueue queue={viewModel.queue} canSend={false} />}
          onAddKey={onOpenSettings}
        />
      ) : (
        <ChatPanelComposerForm
          promptRef={promptRef}
          dictation={dictation}
          prompt={viewModel.prompt}
          draftPictures={draftPictures}
          attachment={attachment}
          isSongBusy={viewModel.controlsDisabled}
          draggedFiles={draggedFiles}
          onPasteFiles={takeFiles}
          agentSendBlocked={agentSendBlocked}
          isBusy={viewModel.isBusy}
          queue={
            <ChatQueue
              queue={viewModel.queue}
              canSend={!inputDisabled}
              onEdit={handleEditQueued}
            />
          }
          contextRefs={viewModel.contextRefs}
          audioTarget={audioTarget}
          audioInpaintTarget={audioInpaintTarget}
          audioReferenceConditioningTarget={audioReferenceConditioningTarget}
          audioTrack={viewModel.audioTrack}
          tracks={viewModel.store.committed.tracks}
          referenceConditioningClipName={viewModel.referenceConditioningClip?.name}
          onPromptChange={viewModel.setPrompt}
          onSend={() => submit(viewModel.prompt)}
          onStop={viewModel.stop}
          onDismissContextRef={viewModel.dismissContextRef}
          onAudioTargetClear={onAudioTargetClear}
          onAudioInpaintTargetClear={onAudioInpaintTargetClear}
          onAudioReferenceConditioningTargetClear={
            onAudioReferenceConditioningTargetClear
          }
          cost={viewModel.cost}
          credits={payment === "credits" ? credits?.credits : undefined}
          modelPicker={
            <ModelPicker
              chat={agentStatus}
              paymentDisabled={viewModel.isBusy}
              chatError={selectError}
              payment={payment}
              onChatSelect={(choice) => void selectModel(choice)}
              onOpenSettings={onOpenSettings}
            />
          }
        />
      )}
    </div>
  );
});
