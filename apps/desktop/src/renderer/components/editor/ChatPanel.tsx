"use client";

import { memo, useEffect, useEffectEvent, useRef } from "react";
import {
  MessageScroller,
  MessageScrollerProvider,
} from "@/components/ui/message-scroller";
import { useChatPanelViewModel } from "@/hooks/useChatPanelViewModel";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { AudioInpaintTarget } from "@/lib/music/audio-inpaint-preview";
import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import type { AudioStemSeparationTarget } from "@/lib/music/audio-stem-separation-preview";
import type { ChatRequest } from "@/lib/agent/chat-request";
import { cn } from "@/lib/utils";
import { useAgentAvailability } from "@/hooks/useAgentAvailability";
import { AgentAvailabilityBanner } from "./AgentAvailabilityBanner";
import { ChatErrorBar } from "./ChatErrorBar";
import { ChatMessageLog } from "./ChatMessageLog";
import { ChatPreviewControls } from "./ChatPreviewControls";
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
  /** A message another panel wants sent. */
  chatRequest?: ChatRequest | null;
  onChatRequestHandled?: () => void;
  planOpenRequest?: import("@/hooks/useCompositionPlanEditorState").ExternalPlanOpenRequest | null;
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
  onOpenSettings?: () => void;
  agentAvailabilityRefreshToken?: number;
}

/** Memoized so that zooming the arrangement does not redraw it. */
export const ChatPanel = memo(function ChatPanel({
  embedded = false,
  audioTarget,
  audioInpaintTarget,
  audioReferenceConditioningTarget,
  audioStemSeparationTarget,
  onAudioTargetClear,
  onAudioInpaintTargetClear,
  onAudioReferenceConditioningTargetClear,
  onAudioStemSeparationTargetClear,
  chatRequest,
  onChatRequestHandled,
  planOpenRequest,
  onPlanOpenRequestHandled,
  onOpenSettings,
  agentAvailabilityRefreshToken = 0,
}: ChatPanelProps) {
  const { availability, agentStatus, selectError, refresh, selectModel } =
    useAgentAvailability(agentAvailabilityRefreshToken);
  const agentSendBlocked =
    availability.status === "loading" ||
    availability.status === "unconfigured" ||
    availability.status === "error";
  const viewModel = useChatPanelViewModel({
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
  });

  const inputDisabled = viewModel.controlsDisabled || agentSendBlocked;

  const guardedHandleSend = (text: string) => {
    if (agentSendBlocked) return;
    viewModel.handleSend(text);
  };

  const promptRef = useRef<HTMLTextAreaElement>(null);
  const handleChatRequest = useEffectEvent(({ text, isDraft }: ChatRequest) => {
    const typed = viewModel.prompt;
    const canSend = !inputDisabled && !isDraft;
    if (canSend) viewModel.handleSend(text);
    // Never lose what the user was typing.
    if (!canSend || typed) viewModel.setPrompt(typed || text);
    if (isDraft) promptRef.current?.focus();
    onChatRequestHandled?.();
  });
  const lastMessage = viewModel.messages.at(-1);
  const handleRetry = agentSendBlocked ? undefined : viewModel.handleRetry;
  const handleApprove = () => {
    const typed = viewModel.prompt;
    viewModel.handleSend("Yes, go ahead");
    // Never lose what the user was typing.
    viewModel.setPrompt(typed);
  };
  const handleEdit = (text: string) => {
    // Never lose what the user was typing.
    const typed = viewModel.prompt.trim();
    if (!typed.includes(text)) {
      viewModel.setPrompt(typed ? `${typed}\n${text}` : text);
    }
    promptRef.current?.focus();
  };
  const { undone } = viewModel;
  const handleGoBack = async (messageId: string, text: string) => {
    if (await viewModel.goBackTo(messageId)) handleEdit(text);
  };
  const handleBringBack = async (request: string) => {
    if (!(await viewModel.bringBackUndone())) return;
    if (viewModel.prompt.trim() === request) viewModel.setPrompt("");
  };
  const isAgentLoading = availability.status === "loading";
  useEffect(() => {
    if (chatRequest && !isAgentLoading) handleChatRequest(chatRequest);
  }, [chatRequest, isAgentLoading]);

  return (
    <div
      className={cn(
        "editor-chat-panel",
        embedded ? "editor-chat-panel-embedded" : undefined,
      )}
      aria-label="Composer assistant"
    >
      <MessageScrollerProvider autoScroll>
        <MessageScroller composer>
          <ChatMessageLog
            messages={viewModel.messages}
            isBusy={viewModel.isBusy}
            showThinking={viewModel.showThinking}
            onSuggestionSelect={guardedHandleSend}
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
                onEdit={handleEdit}
                goBackDisabled={!viewModel.canRestoreSong}
                onGoBack={
                  viewModel.canGoBackTo(message.id)
                    ? (text) => void handleGoBack(message.id, text)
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
                  message === lastMessage && !viewModel.error ? handleRetry : undefined
                }
                onApprove={
                  message === lastMessage && !inputDisabled ? handleApprove : undefined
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

      {viewModel.error && (
        <ChatErrorBar
          message={viewModel.error.message}
          onRetry={handleRetry}
          onDismiss={viewModel.clearError}
        />
      )}
      {viewModel.restoreError && (
        <ChatErrorBar
          message={viewModel.restoreError}
          onDismiss={viewModel.clearRestoreError}
        />
      )}

      {viewModel.preview && (
        <ChatPreviewControls
          preview={viewModel.preview}
          isBusy={viewModel.controlsDisabled}
          actionError={
            viewModel.applyError?.message ?? viewModel.rejectError?.message ?? null
          }
          onSelectTake={(takeId) =>
            viewModel.dispatch({ type: "SET_ACTIVE_TAKE", takeId })
          }
          onApply={viewModel.applyPreview}
          onReject={viewModel.rejectPreview}
        />
      )}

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
        previewActive={viewModel.preview != null}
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

      <ChatPanelComposerForm
        promptRef={promptRef}
        prompt={viewModel.prompt}
        inputDisabled={inputDisabled}
        agentSendBlocked={agentSendBlocked}
        isBusy={viewModel.isBusy}
        contextRefs={viewModel.contextRefs}
        audioTarget={audioTarget}
        audioInpaintTarget={audioInpaintTarget}
        audioReferenceConditioningTarget={audioReferenceConditioningTarget}
        audioStemSeparationTarget={audioStemSeparationTarget}
        audioTrack={viewModel.audioTrack}
        tracks={viewModel.store.committed.tracks}
        referenceConditioningClipName={viewModel.referenceConditioningClip?.name}
        stemSeparationClipName={viewModel.stemSeparationClip?.name}
        onPromptChange={viewModel.setPrompt}
        onSend={guardedHandleSend}
        onStop={viewModel.stop}
        onDismissContextRef={viewModel.dismissContextRef}
        onAudioTargetClear={onAudioTargetClear}
        onAudioInpaintTargetClear={onAudioInpaintTargetClear}
        onAudioReferenceConditioningTargetClear={
          onAudioReferenceConditioningTargetClear
        }
        onAudioStemSeparationTargetClear={onAudioStemSeparationTargetClear}
        modelPicker={
          <ModelPicker
            chat={agentStatus}
            // Every step of a turn asks for the model again.
            chatDisabled={viewModel.isBusy}
            chatError={selectError}
            onChatSelect={(choice) => void selectModel(choice)}
            onOpenSettings={onOpenSettings}
          />
        }
      />
    </div>
  );
});
