"use client";

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { UIMessage } from "ai";

import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { AudioInpaintTarget } from "@/lib/music/audio-inpaint-preview";
import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import type { AudioStemSeparationTarget } from "@/lib/music/audio-stem-separation-preview";
import { useProjectStore } from "@/hooks/useProjectStore";
import { useComposerChat } from "@/hooks/useComposerChat";
import { shouldAutoApplyAudio } from "@/lib/project/preview-apply";
import { usePreviewActions } from "@/hooks/PreviewActionsProvider";
import { useChatPanelPlanEditor } from "@/hooks/useChatPanelPlanEditor";
import { useStableChatToolDeps } from "@/hooks/useStableChatToolDeps";
import { buildChatContextRefs } from "@/lib/agent/chat-context-refs";
import { dismissChatContextRef } from "@/lib/agent/chat-context-dismiss";
import type { AgentContextRef } from "../../shared/agent-chat";
import type { ExternalPlanOpenRequest } from "@/hooks/useCompositionPlanEditorState";

const MUSIC_TOOL_NAMES = new Set([
  "generateAudio",
  "draftCompositionPlan",
  "generateAudioFromPlan",
]);

function getToolNameFromPart(part: UIMessage["parts"][number]): string | null {
  if (part.type === "dynamic-tool") return part.toolName;
  if (part.type.startsWith("tool-")) return part.type.slice("tool-".length);
  return null;
}

function isToolPart(part: UIMessage["parts"][number]): boolean {
  return part.type === "dynamic-tool" || part.type.startsWith("tool-");
}

function messageHasActiveMusicTool(message: UIMessage): boolean {
  return message.parts.some((part) => {
    if (!isToolPart(part) || !("state" in part)) {
      return false;
    }
    const toolName = getToolNameFromPart(part);
    if (!toolName || !MUSIC_TOOL_NAMES.has(toolName)) {
      return false;
    }
    const state = part.state as string;
    return state === "input-streaming" || state === "input-available";
  });
}

function hasStreamingVisibleText(messages: UIMessage[]): boolean {
  const last = messages[messages.length - 1];
  if (!last || last.role !== "assistant") return false;
  return last.parts.some(
    (part) => part.type === "text" && part.text.trim().length > 0,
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
  const showThinking = isBusy && !hasStreamingVisibleText(messages);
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
    dismissContextRef,
    onAudioTargetClear,
    onAudioInpaintTargetClear,
    onAudioReferenceConditioningTargetClear,
    onAudioStemSeparationTargetClear,
    ...planEditor,
  };
}
