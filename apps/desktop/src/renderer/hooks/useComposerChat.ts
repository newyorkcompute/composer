"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import {
  lastAssistantMessageIsCompleteWithToolCalls,
  type UIMessage,
} from "ai";

import type { AgentContextRef } from "../../shared/agent-chat";
import type { StoredChat } from "../../shared/chat-file";
import type { AudioStemSeparationTarget } from "@/lib/music/audio-stem-separation-preview";
import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import { dispatchAndRender } from "@/hooks/dispatch-and-render";
import { buildCompactProjectContext } from "@/lib/agent/context";
import {
  executeChatTool,
  type ChatToolDeps,
} from "@/lib/agent/chat-tools";
import { recordToolChanges } from "@/lib/agent/record-tool-changes";
import { withEditorToolLock } from "@/lib/agent/editor-tool-lock";
import { IpcChatTransport, type AgentSendBody } from "@/lib/agent/ipc-transport";
import { cancelTrackedMusicRequests } from "@/lib/music/music-request-tracker";
import { clearTrackedMusicProgress } from "@/lib/music/music-ipc";
import { clearPreviewRegistryOnProjectLoad } from "@/lib/preview/preview-actions";
import { setComposerChatBusy } from "@/lib/preview/composer-chat-activity";
import { useProjectStore } from "@/hooks/useProjectStore";
import { useSongCheckpoints, type UndoneRequests } from "@/hooks/useSongCheckpoints";

export interface ComposerChatHelpers {
  messages: UIMessage[];
  status: ReturnType<typeof useChat>["status"];
  error: Error | undefined;
  isBusy: boolean;
  sendChatMessage(text: string, contextRefs?: AgentContextRef[]): void;
  /** Runs the last request again, in place of its reply. */
  retryLastTurn(contextRefs?: AgentContextRef[]): void;
  /** Whether the song can return to how it was before this message. */
  canGoBackTo(messageId: string): boolean;
  /** Returns the song and the chat to before a message. Resolves to whether that worked. */
  goBackTo(messageId: string): Promise<boolean>;
  /** What going back took out, until the next request. */
  undone: UndoneRequests | null;
  bringBackUndone(): Promise<boolean>;
  restoreError: string | null;
  clearRestoreError(): void;
  stop(): void;
  clearError(): void;
}

export interface UseComposerChatOptions {
  getAudioStemSeparationTarget?: () => AudioStemSeparationTarget | null;
  getAudioReferenceConditioningTarget?: () => AudioReferenceConditioningTarget | null;
}

/**
 * Wires `useChat` to the main-process agent over IPC and executes every
 * tool call against the project store (client-side tool pattern).
 */
export function useComposerChat(
  options: UseComposerChatOptions = {},
): ComposerChatHelpers {
  const { store, dispatch, projectGeneration } = useProjectStore();
  const getAudioStemSeparationTargetRef = useRef(
    options.getAudioStemSeparationTarget,
  );
  const getAudioReferenceConditioningTargetRef = useRef(
    options.getAudioReferenceConditioningTarget,
  );
  useLayoutEffect(() => {
    getAudioStemSeparationTargetRef.current =
      options.getAudioStemSeparationTarget;
  });
  useLayoutEffect(() => {
    getAudioReferenceConditioningTargetRef.current =
      options.getAudioReferenceConditioningTarget;
  });
  const storeRef = useRef(store);
  useLayoutEffect(() => {
    storeRef.current = store;
  });
  const generationRef = useRef(projectGeneration);
  useLayoutEffect(() => {
    generationRef.current = projectGeneration;
  });

  const transport = useMemo(
    () =>
      new IpcChatTransport({
        getContext: () => buildCompactProjectContext(storeRef.current.committed),
      }),
    [],
  );

  const addToolResultRef = useRef<
    ReturnType<typeof useChat>["addToolResult"] | null
  >(null);

  const chat = useChat({
    transport,
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
    onToolCall: async ({ toolCall }) => {
      await withEditorToolLock(async () => {
        const deps: ChatToolDeps = {
          getStore: () => storeRef.current,
          dispatch: (action) => dispatchAndRender(dispatch, action),
          getProjectGeneration: () => generationRef.current,
          getAudioStemSeparationTarget: () =>
            getAudioStemSeparationTargetRef.current?.() ?? null,
          getAudioReferenceConditioningTarget: () =>
            getAudioReferenceConditioningTargetRef.current?.() ?? null,
        };
        const addToolResult = addToolResultRef.current;
        if (!addToolResult) return;
        try {
          const output = await recordToolChanges(deps, (recordingDeps) =>
            executeChatTool(toolCall.toolName, toolCall.input, recordingDeps),
          );
          void addToolResult({
            tool: toolCall.toolName,
            toolCallId: toolCall.toolCallId,
            output,
          });
        } catch (error) {
          void addToolResult({
            state: "output-error",
            tool: toolCall.toolName,
            toolCallId: toolCall.toolCallId,
            errorText:
              error instanceof Error ? error.message : "Tool execution failed.",
          });
        }
      });
    },
  });
  useLayoutEffect(() => {
    addToolResultRef.current = chat.addToolResult;
  }, [chat.addToolResult]);

  useEffect(() => {
    cancelTrackedMusicRequests();
    clearTrackedMusicProgress();
  }, [projectGeneration]);

  const { sendMessage, regenerate, stop, clearError, status, messages, error, setMessages } =
    chat;
  const checkpoints = useSongCheckpoints({
    storeRef,
    generationRef,
    dispatch,
    messages,
    setMessages,
  });
  const { reset: resetCheckpoints, save: saveCheckpoint, forgetUndone, undone } = checkpoints;

  // Persist chat history as a chat.json sidecar in the project directory.
  // Reload whenever the project session changes (open/new project).
  const projectId = store.committed.id;
  const persistenceKey = `${projectGeneration}:${projectId}`;
  const loadedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (loadedKeyRef.current === persistenceKey) return;
    loadedKeyRef.current = persistenceKey;
    clearPreviewRegistryOnProjectLoad();
    let cancelled = false;
    void window.composer.chat
      .load()
      .then((stored) => {
        if (cancelled || loadedKeyRef.current !== persistenceKey) return;
        const loaded = stored?.chatId === projectId ? stored : null;
        setMessages((loaded?.messages ?? []) as UIMessage[]);
        resetCheckpoints(loaded);
      })
      .catch(() => {
        if (cancelled) return;
        setMessages([]);
        resetCheckpoints(null);
      });
    return () => {
      cancelled = true;
    };
  }, [persistenceKey, projectId, resetCheckpoints, setMessages]);

  useEffect(() => {
    if (status !== "ready" || (messages.length === 0 && !undone)) return;
    if (loadedKeyRef.current !== persistenceKey) return;
    const timeout = window.setTimeout(() => {
      void window.composer.chat
        .save({
          version: 1,
          chatId: projectId,
          updatedAt: new Date().toISOString(),
          messages: messages as StoredChat["messages"],
          ...(undone && { undone: undone as StoredChat["undone"] }),
        })
        .catch(console.error);
    }, 1000);
    return () => window.clearTimeout(timeout);
  }, [messages, persistenceKey, projectId, status, undone]);

  // The SDK can briefly report ready between automatic tool continuations.
  const [turnPending, setTurnPending] = useState(false);
  const runTurn = useCallback(
    (
      start: (options: { body: AgentSendBody }) => Promise<void>,
      contextRefs?: AgentContextRef[],
    ) => {
      setTurnPending(true);
      forgetUndone();
      const body = contextRefs?.length ? { contextRefs } : {};
      void start({ body }).finally(() => setTurnPending(false));
    },
    [forgetUndone],
  );
  const sendChatMessage = useCallback(
    (text: string, contextRefs?: AgentContextRef[]) => {
      const id = crypto.randomUUID();
      saveCheckpoint(id);
      runTurn(
        (options) =>
          sendMessage({ id, role: "user", parts: [{ type: "text", text }] }, options),
        contextRefs,
      );
    },
    [runTurn, saveCheckpoint, sendMessage],
  );
  const retryLastTurn = useCallback(
    (contextRefs?: AgentContextRef[]) => runTurn(regenerate, contextRefs),
    [runTurn, regenerate],
  );

  const isBusy = turnPending || status === "submitted" || status === "streaming";

  useEffect(() => {
    setComposerChatBusy(isBusy);
    return () => setComposerChatBusy(false);
  }, [isBusy]);

  return {
    messages,
    status,
    error,
    isBusy,
    sendChatMessage,
    retryLastTurn,
    canGoBackTo: (messageId) => checkpoints.ids.has(messageId),
    goBackTo: async (messageId) => {
      const isBack = await checkpoints.goBack(messageId);
      if (isBack) clearError();
      return isBack;
    },
    undone,
    bringBackUndone: checkpoints.bringBack,
    restoreError: checkpoints.error,
    clearRestoreError: checkpoints.clearError,
    stop: () => {
      cancelTrackedMusicRequests();
      clearTrackedMusicProgress();
      void stop();
    },
    clearError,
  };
}
