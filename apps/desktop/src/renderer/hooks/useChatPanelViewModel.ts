"use client";

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { UIMessage } from "ai";

import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { AudioInpaintTarget } from "@/lib/music/audio-inpaint-preview";
import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import { useProjectStore } from "@/hooks/useProjectStore";
import { useComposerChat } from "@/hooks/useComposerChat";
import { useDraftPictures } from "@/hooks/useDraftPictures";
import { useComposerBusy } from "@/hooks/useComposerBusy";
import { useChatPanelPlanEditor } from "@/hooks/useChatPanelPlanEditor";
import { useStableChatToolDeps } from "@/hooks/useStableChatToolDeps";
import { isToolRunning, toolNameOfPart } from "@/lib/agent/tool-parts";
import { canResumeReply, canRetryLastTurn } from "@/lib/agent/chat-retry";
import { buildChatContextRefs } from "@/lib/agent/chat-context-refs";
import { dismissChatContextRef } from "@/lib/agent/chat-context-dismiss";
import type { ChatPicture } from "@composer/assistant/chat-pictures";
import type { AgentContextRef } from "@composer/assistant/chat-request";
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
  audioTarget: AudioGenerationTarget | null;
  audioInpaintTarget?: AudioInpaintTarget | null;
  audioReferenceConditioningTarget?: AudioReferenceConditioningTarget | null;
  onAudioTargetClear: () => void;
  onAudioInpaintTargetClear: () => void;
  onAudioReferenceConditioningTargetClear: () => void;
  planOpenRequest?: ExternalPlanOpenRequest | null;
  onPlanOpenRequestHandled?: () => void;
}

export function useChatPanelViewModel(options: UseChatPanelViewModelOptions) {
  const {
    audioTarget,
    audioInpaintTarget,
    audioReferenceConditioningTarget,
    onAudioTargetClear,
    onAudioInpaintTargetClear,
    onAudioReferenceConditioningTargetClear,
    planOpenRequest,
    onPlanOpenRequestHandled,
  } = options;

  const { store, dispatch, projectGeneration } = useProjectStore();
  const [prompt, setPrompt] = useState("");
  const draftPictures = useDraftPictures();
  const audioReferenceConditioningTargetRef = useRef(
    audioReferenceConditioningTarget,
  );

  useLayoutEffect(() => {
    audioReferenceConditioningTargetRef.current = audioReferenceConditioningTarget;
  });

  const contextRefs = useMemo(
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

  const {
    messages,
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
    restoreError,
    clearRestoreError,
    stop,
    clearError,
  } = useComposerChat({
    getAudioReferenceConditioningTarget: () =>
      audioReferenceConditioningTargetRef.current ?? null,
    contextRefs,
  });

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

  const { remove: removeDraftPictures } = draftPictures;
  const handleSend = useCallback(
    (text: string, pictures: readonly ChatPicture[] = []) => {
      const trimmed = text.trim();
      if ((!trimmed && pictures.length === 0) || controlsDisabled) return;

      const refs = buildChatContextRefs(store.committed, {
        audioTarget,
        audioInpaintTarget,
        audioReferenceConditioningTarget,
      });
      sendChatMessage(trimmed, refs.length > 0 ? refs : undefined, pictures);
      setPrompt("");
      removeDraftPictures(pictures);
    },
    [
      audioInpaintTarget,
      audioReferenceConditioningTarget,
      audioTarget,
      controlsDisabled,
      removeDraftPictures,
      sendChatMessage,
      store.committed,
    ],
  );

  const handleRetry =
    isBusy || controlsDisabled || !canRetryLastTurn(messages)
      ? undefined
      : () => retryLastTurn(contextRefs);

  const handleResume =
    isBusy || controlsDisabled || !canResumeReply(messages) ? undefined : () => resumeReply(contextRefs);

  const canRestoreSong = !isBusy && !controlsDisabled;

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
    draftPictures,
    messages,
    error,
    isBusy,
    stop,
    clearError,
    controlsDisabled,
    contextRefs,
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
    canGoBackTo,
    goBackTo,
    undone,
    cost,
    bringBackUndone,
    restoreError,
    clearRestoreError,
    dismissContextRef,
    ...planEditor,
  };
}
