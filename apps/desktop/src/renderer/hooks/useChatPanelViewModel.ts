"use client";

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { UIMessage } from "ai";

import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { AudioInpaintTarget } from "@/lib/music/audio-inpaint-preview";
import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import { audioEngine } from "@/lib/audio/audio-engine";
import { useProjectStore } from "@/hooks/useProjectStore";
import { useComposerChat, type ComposerChatHelpers } from "@/hooks/useComposerChat";
import type { MoveCycleWithBars } from "@/hooks/useCycleWithSong";
import { useDraftPictures } from "@/hooks/useDraftPictures";
import { useDraftPrompt } from "@/hooks/useDraftPrompt";
import { useMessageQueue, type QueuedMessage } from "@/hooks/useMessageQueue";
import { useComposerBusy } from "@/hooks/useComposerBusy";
import { useChatPanelPlanEditor } from "@/hooks/useChatPanelPlanEditor";
import { useStableChatToolDeps } from "@/hooks/useStableChatToolDeps";
import {
  asksUser,
  isToolRunning,
  songChangingRequests,
  toolNameOfPart,
} from "@/lib/agent/tool-parts";
import { canResumeReply, canRetryLastTurn } from "@/lib/agent/chat-retry";
import { findAttachedAudio } from "@/lib/agent/attached-audio";
import { buildChatContextRefs, clipContextRefs, contextRefsInSong } from "@/lib/agent/chat-context-refs";
import { dismissChatContextRef } from "@/lib/agent/chat-context-dismiss";
import type { ChatPicture } from "@composer/assistant/chat-pictures";
import type { AgentContextRef } from "@composer/assistant/chat-request";
import type { Project } from "@composer/song";
import type { ExternalPlanOpenRequest } from "@/hooks/useCompositionPlanEditorState";

const MUSIC_TOOL_NAMES = new Set([
  "generateAudio",
  "draftCompositionPlan",
  "generateAudioFromPlan",
]);

function messageHasActiveMusicTool(message: UIMessage): boolean {
  return message.parts.some(
    (part) =>
      isToolRunning(part) && MUSIC_TOOL_NAMES.has(toolNameOfPart(part) ?? ""),
  );
}

/** Streaming text or a running tool already shows that something is happening. */
function showsActivity(message: UIMessage | undefined): boolean {
  if (message?.role !== "assistant") return false;
  const part = message.parts.at(-1);
  if (!part) return false;
  return (
    (part.type === "text" && part.text.trim().length > 0) || isToolRunning(part)
  );
}

export interface UseChatPanelViewModelOptions {
  /** Whether no chat model can answer now. */
  isSendBlocked: boolean;
  audioTarget: AudioGenerationTarget | null;
  audioInpaintTarget?: AudioInpaintTarget | null;
  audioReferenceConditioningTarget?: AudioReferenceConditioningTarget | null;
  onAudioTargetClear: () => void;
  onAudioInpaintTargetClear: () => void;
  onAudioReferenceConditioningTargetClear: () => void;
  planOpenRequest?: ExternalPlanOpenRequest | null;
  onPlanOpenRequestHandled?: () => void;
  moveCycleWithBars?: MoveCycleWithBars;
}

/** Without `contextRefs`, a message is about what is selected as it is sent. */
type NewMessage = Omit<QueuedMessage, "id" | "contextRefs"> & Partial<Pick<QueuedMessage, "contextRefs">>;

/** A message is about its own clip if it has one, or else about what is selected. */
const refsAbout = (project: Project, clipId: string | undefined, selected: AgentContextRef[]) =>
  clipId ? clipContextRefs(project, clipId) : selected;

/** Messages from before the current chat are hidden until the user asks for them. */
function useEarlierMessages({
  messages,
  earlierMessages,
  startNewChat,
  returnToEarlierChat,
}: Pick<ComposerChatHelpers, "messages" | "earlierMessages" | "startNewChat" | "returnToEarlierChat">) {
  const chatStartId = earlierMessages.at(-1)?.id;
  /** Asking counts for one chat, so the next one starts empty again. */
  const [shownBeforeId, setShownBeforeId] = useState<string>();
  const isEmpty = messages.length === 0;
  const hasHidden = chatStartId !== undefined && (isEmpty || shownBeforeId !== chatStartId);
  // An empty chat gives way to the one before it.
  const show = isEmpty ? returnToEarlierChat : () => setShownBeforeId(chatStartId);
  return {
    shownMessages: useMemo(
      () => (hasHidden ? messages : [...earlierMessages, ...messages]),
      [earlierMessages, hasHidden, messages],
    ),
    /** Hidden ones count too. */
    hasMessages: messages.length + earlierMessages.length > 0,
    /** Undefined when all are shown. */
    showEarlierMessages: hasHidden ? show : undefined,
    /** Undefined while there is nothing to leave. */
    startNewChat: isEmpty ? undefined : startNewChat,
  };
}

/** Nothing asks for an answer or a retry in messages that came with the song from somewhere else. */
const newestOwnMessage = (messages: readonly UIMessage[], isLastOutside: boolean) =>
  isLastOutside ? undefined : messages.at(-1);

/** A message can be taken back before it goes out. The reply that stopped for it then waits for the user. */
const errorToShow = (
  { error, stoppedForMessage }: Pick<ComposerChatHelpers, "error" | "stoppedForMessage">,
  isMessageWaiting: boolean,
) => error ?? (isMessageWaiting ? undefined : stoppedForMessage);

export function useChatPanelViewModel(options: UseChatPanelViewModelOptions) {
  const {
    isSendBlocked,
    audioTarget,
    audioInpaintTarget,
    audioReferenceConditioningTarget,
    onAudioTargetClear,
    onAudioInpaintTargetClear,
    onAudioReferenceConditioningTargetClear,
    planOpenRequest,
    onPlanOpenRequestHandled,
    moveCycleWithBars,
  } = options;

  const { store, dispatch, projectGeneration } = useProjectStore();
  const { prompt, setPrompt, draftClipId, draftClipNewTrackId, setDraftClipId } = useDraftPrompt(
    projectGeneration,
    (clipId) => findAttachedAudio(store.committed, clipId) !== null,
  );
  const draftPictures = useDraftPictures();
  const audioReferenceConditioningTargetRef = useRef(
    audioReferenceConditioningTarget,
  );

  useLayoutEffect(() => {
    audioReferenceConditioningTargetRef.current = audioReferenceConditioningTarget;
  });

  const selectedRefs = useMemo(
    () =>
      buildChatContextRefs(store.committed, {
        audioTarget,
        audioInpaintTarget,
        audioReferenceConditioningTarget,
      }),
    [
      audioInpaintTarget,
      audioReferenceConditioningTarget,
      audioTarget,
      store.committed,
    ],
  );

  const isMessageWaitingRef = useRef(false);
  const chat = useComposerChat({
    isMessageWaiting: () => isMessageWaitingRef.current,
    getAudioReferenceConditioningTarget: () =>
      audioReferenceConditioningTargetRef.current ?? null,
    moveCycleWithBars,
    contextRefs: selectedRefs,
  });
  const {
    messages,
    chatEndIds,
    error,
    isBusy,
    sendChatMessage,
    retryLastTurn,
    resumeReply,
    connection,
    canGoBackTo,
    goBackTo,
    undone,
    cost,
    bringBackUndone,
    isLastOutside,
    hasOutsideMessages,
    trustOutsideMessages,
    restoreError,
    clearRestoreError,
    stop,
    clearError,
  } = chat;

  const controlsDisabled = useComposerBusy();

  const audioTrack = audioTarget
    ? store.committed.tracks.find((track) => track.id === audioTarget.trackId)
    : null;

  const referenceConditioningClip = audioReferenceConditioningTarget
    ? store.committed.tracks
        .flatMap((track) => (track.kind === "audio" ? track.clips : []))
        .find((clip) => clip.id === audioReferenceConditioningTarget.clipId)
    : undefined;

  const showThinking = isBusy && !showsActivity(messages.at(-1));
  const showMusicProgress = messages.some(messageHasActiveMusicTool);
  const persistenceKey = `${projectGeneration}:${store.committed.id}`;

  const planEditor = useChatPanelPlanEditor({
    messages,
    persistenceKey,
    planOpenRequest,
    onPlanOpenRequestHandled,
  });

  const planToolDeps = useStableChatToolDeps(store, dispatch, projectGeneration);

  const lastOwnMessage = newestOwnMessage(messages, isLastOutside);
  const isWorking = isBusy || controlsDisabled;
  const queue = useMessageQueue({
    songKey: persistenceKey,
    isBusy: isWorking || connection !== "ok",
    canContinue: !error && !isSendBlocked && !asksUser(lastOwnMessage),
    send: (message) => sendNow({ ...message, contextRefs: contextRefsInSong(message.contextRefs, store.committed) }),
  });

  useLayoutEffect(() => {
    isMessageWaitingRef.current = queue.isNextWaiting;
  });

  const sendNow = ({ text, contextRefs, pictures, playheadBeat, clipId }: NewMessage) => {
    queue.release();
    sendChatMessage(text, contextRefs, pictures, playheadBeat, clipId);
  };

  const { remove: removeDraftPictures } = draftPictures;
  /**
   * Sends a message, or lines it up while something still works on the song. It is about what is
   * selected, or about one clip.
   */
  const handleSend = (text: string, pictures: readonly ChatPicture[] = [], clipId?: string) => {
    const refs = refsAbout(store.committed, clipId, selectedRefs);
    const message = {
      text: text.trim(),
      pictures,
      contextRefs: refs,
      clipId,
      playheadBeat: audioEngine.getCurrentBeat(),
    };
    if (!message.text && pictures.length === 0) return;
    // Also in the moment before the next one goes out, or this one would overtake it.
    const isBehindOthers = queue.messages.length > 0 && !queue.isPaused;
    if (isWorking || isBehindOthers) queue.add(message);
    else sendNow({ ...message, contextRefs: refs.length > 0 ? refs : undefined });
    setPrompt("");
    if (clipId === draftClipId) setDraftClipId(undefined);
    removeDraftPictures(pictures);
  };

  const handleRetry =
    isWorking || !canRetryLastTurn(messages)
      ? undefined
      : () => {
          queue.release();
          retryLastTurn();
        };

  const handleResume =
    isWorking || !canResumeReply(messages)
      ? undefined
      : () => {
          queue.release();
          resumeReply();
        };

  const canRestoreSong = !isWorking;
  const { shownMessages, hasMessages, showEarlierMessages, startNewChat } = useEarlierMessages({
    ...chat,
    startNewChat: () => {
      queue.hold();
      chat.startNewChat();
    },
  });
  const songChanging = songChangingRequests(shownMessages);

  const dismissContextRef = useCallback(
    (ref: AgentContextRef) => {
      dismissChatContextRef({
        ref,
        project: store.committed,
        audioTarget,
        audioInpaintTarget,
        audioReferenceConditioningTarget,
        dispatch,
        onAudioTargetClear,
        onAudioInpaintTargetClear,
        onAudioReferenceConditioningTargetClear,
      });
    },
    [
      audioInpaintTarget,
      audioReferenceConditioningTarget,
      audioTarget,
      dispatch,
      onAudioInpaintTargetClear,
      onAudioReferenceConditioningTargetClear,
      onAudioTargetClear,
      store.committed,
    ],
  );

  return {
    store,
    dispatch,
    projectGeneration,
    prompt,
    setPrompt,
    draftClipId,
    setDraftClipId,
    draftClipNewTrackId,
    draftPictures,
    messages: shownMessages,
    hasMessages,
    chatEndIds,
    startNewChat,
    showEarlierMessages,
    error: errorToShow(chat, queue.isNextWaiting),
    isBusy,
    stop: () => {
      queue.hold();
      stop();
    },
    clearError: () => {
      queue.hold();
      clearError();
    },
    controlsDisabled,
    isWorking,
    queue,
    /** What the message in the box is about. */
    contextRefs: refsAbout(store.committed, draftClipId, selectedRefs),
    audioTrack,
    referenceConditioningClip,
    showThinking,
    showMusicProgress,
    persistenceKey,
    planToolDeps,
    handleSend,
    handleRetry,
    handleResume,
    connection,
    canRestoreSong,
    canGoBackTo: (messageId: string) => songChanging.has(messageId) && canGoBackTo(messageId),
    goBackTo: (messageId: string) => {
      queue.hold();
      return goBackTo(messageId);
    },
    undone,
    cost,
    bringBackUndone,
    lastOwnMessage,
    hasOutsideMessages,
    trustOutsideMessages,
    restoreError,
    clearRestoreError,
    dismissContextRef: draftClipId ? () => setDraftClipId(undefined) : dismissContextRef,
    ...planEditor,
  };
}
