"use client";

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { UIMessage } from "ai";

import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { AudioInpaintTarget } from "@/lib/music/audio-inpaint-preview";
import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import type { AudioStemSeparationTarget } from "@/lib/music/audio-stem-separation-preview";
import { useProjectStore } from "@/hooks/useProjectStore";
import { useComposerChat } from "@/hooks/useComposerChat";
import { shouldAutoApplyAudio } from "@composer/song/preview-apply";
import { usePreviewActions } from "@/hooks/PreviewActionsProvider";
import { useChatPanelPlanEditor } from "@/hooks/useChatPanelPlanEditor";
import { useStableChatToolDeps } from "@/hooks/useStableChatToolDeps";
import { isToolRunning, toolNameOfPart } from "@/lib/agent/tool-parts";
import { canRetryLastTurn } from "@/lib/agent/chat-retry";
import { buildChatContextRefs } from "@/lib/agent/chat-context-refs";
import { dismissChatContextRef } from "@/lib/agent/chat-context-dismiss";
import type { AgentContextRef } from "../../shared/agent-chat";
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
  audioStemSeparationTarget?: AudioStemSeparationTarget | null;
  onAudioTargetClear: () => void;
  onAudioInpaintTargetClear: () => void;
  onAudioReferenceConditioningTargetClear: () => void;
  onAudioStemSeparationTargetClear: () => void;
  planOpenRequest?: ExternalPlanOpenRequest | null;
  onPlanOpenRequestHandled?: () => void;
}

export function useChatPanelViewModel(options: UseChatPanelViewModelOptions) {
  const {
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
  } = options;

  const { store, dispatch, projectGeneration } = useProjectStore();
  const [prompt, setPrompt] = useState("");
  const audioStemSeparationTargetRef = useRef(audioStemSeparationTarget);
  const audioReferenceConditioningTargetRef = useRef(
    audioReferenceConditioningTarget,
  );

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
    retryLastTurn,
    canGoBackTo,
    goBackTo,
    undone,
    bringBackUndone,
    restoreError,
    clearRestoreError,
    stop,
    clearError,
  } = useComposerChat({
    getAudioStemSeparationTarget: () =>
      audioStemSeparationTargetRef.current ?? null,
    getAudioReferenceConditioningTarget: () =>
      audioReferenceConditioningTargetRef.current ?? null,
  });

  const {
    applyPreview,
    rejectPreview,
    applyError,
    rejectError,
    clearActionErrors,
    isRejecting,
    controlsDisabled,
  } = usePreviewActions();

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
    ? store.committed.tracks.find((track) => track.id === audioTarget.trackId)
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

  const preview = shouldAutoApplyAudio(store) ? null : store.preview;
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

  const handleSend = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || controlsDisabled) return;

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
      controlsDisabled,
      sendChatMessage,
      store.committed,
    ],
  );

  const handleRetry =
    isBusy || controlsDisabled || !canRetryLastTurn(messages)
      ? undefined
      : () => retryLastTurn(contextRefs);

  // A preview belongs to the song as it is now, so it is settled first.
  const canRestoreSong = !isBusy && !controlsDisabled && store.preview === null;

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

  return {
    store,
    dispatch,
    projectGeneration,
    prompt,
    setPrompt,
    messages,
    error,
    isBusy,
    stop,
    clearError,
    applyPreview,
    rejectPreview,
    applyError,
    rejectError,
    clearActionErrors,
    isRejecting,
    controlsDisabled,
    contextRefs,
    audioTarget,
    audioInpaintTarget,
    audioReferenceConditioningTarget,
    audioStemSeparationTarget,
    audioTrack,
    referenceConditioningClip,
    stemSeparationClip,
    preview,
    showThinking,
    showMusicProgress,
    persistenceKey,
    planToolDeps,
    handleSend,
    handleRetry,
    canRestoreSong,
    canGoBackTo,
    goBackTo,
    undone,
    bringBackUndone,
    restoreError,
    clearRestoreError,
    dismissContextRef,
    onAudioTargetClear,
    onAudioInpaintTargetClear,
    onAudioReferenceConditioningTargetClear,
    onAudioStemSeparationTargetClear,
    ...planEditor,
  };
}
