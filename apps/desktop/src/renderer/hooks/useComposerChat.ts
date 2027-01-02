"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import {
  lastAssistantMessageIsCompleteWithToolCalls,
  type UIMessage,
} from "ai";

import type { ChatPicture } from "@composer/assistant/chat-pictures";
import type { AgentContextRef } from "@composer/assistant/chat-request";
import { joinMessages } from "@composer/assistant/chat-summary";
import { isEarlyEnd } from "../../shared/agent-chat";
import { isPaidCall, MAX_PAID_CALLS } from "../../shared/paid-calls";
import { NO_COST, type SessionCost } from "../../shared/session-cost";
import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import { dispatchAndRender } from "@/hooks/dispatch-and-render";
import type { MoveCycleWithBars } from "@/hooks/useCycleWithSong";
import { audioEngine } from "@/lib/audio/audio-engine";
import { buildCompactProjectContext } from "@/lib/agent/context";
import { plugins } from "@/lib/audio/plugins";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { executeChatTool } from "@/lib/agent/chat-tools";
import type { TrackEdit, TrackRestore } from "@/lib/agent/track-edits";
import { recordToolChanges } from "@/lib/agent/record-tool-changes";
import { serviceReason } from "@/lib/agent/service-reason";
import { getMusicProviderSelectionSnapshot } from "@/hooks/music-provider-selection";
import { withEditorToolLock } from "@/lib/agent/editor-tool-lock";
import { ChatPausedError, IpcChatTransport, type AgentSendBody } from "@/lib/agent/ipc-transport";
import { clipContextRefs } from "@/lib/agent/chat-context-refs";
import { chatStartIndex } from "@/lib/agent/fresh-start";
import { asksUser, toolNameOfPart } from "@/lib/agent/tool-parts";
import {
  countSteps,
  requestClipId,
  withoutCutOffStep,
  withoutHalfCalls,
  type RequestMetadata,
} from "@/lib/agent/chat-retry";
import { cancelTrackedMusicRequests } from "@/lib/music/music-request-tracker";
import { clearPreviewRegistryOnProjectLoad } from "@/lib/preview/preview-actions";
import { setComposerChatBusy } from "@/lib/preview/composer-chat-activity";
import { useProjectStore, useProjectStoreMeta } from "@/hooks/useProjectStore";
import { resolveProject } from "@composer/song";
import { useChatAutosave } from "@/hooks/useChatAutosave";
import { useConnectionRetry, useRetryCount, type ChatConnection } from "@/hooks/useConnectionRetry";
import { useSessionCost } from "@/hooks/useSessionCost";
import { useSongCheckpoints, type UndoneRequests } from "@/hooks/useSongCheckpoints";

export interface ComposerChatHelpers {
  /** What the user wrote and got since the last fresh start. The model gets only these. */
  messages: UIMessage[];
  earlierMessages: UIMessage[];
  /** The last message before each fresh start. */
  chatEndIds: ReadonlySet<string>;
  /** From here on, the model gets none of the messages so far. The song stays as it is. */
  startFresh(): void;
  /** Takes back the last fresh start, also after something was sent since. */
  undoFreshStart(): void;
  status: ReturnType<typeof useChat>["status"];
  error: Error | undefined;
  /** Set after a reply that stopped only to make room for a message. It matters once none waits. */
  stoppedForMessage: Error | undefined;
  isBusy: boolean;
  sendChatMessage(
    text: string,
    contextRefs?: AgentContextRef[],
    pictures?: readonly ChatPicture[],
    /** Where the playhead was as it was written, if that was earlier. */
    playheadBeat?: number,
    /** The one clip it is about. `contextRefs` are about it too. */
    clipId?: string,
  ): void;
  /** Runs the last request again, in place of its reply. */
  retryLastTurn(): void;
  /** Goes on with a reply that failed, after what it already did. */
  resumeReply(): void;
  connection: ChatConnection;
  /** Whether the song can return to how it was before this message. */
  canGoBackTo(messageId: string): boolean;
  /** Returns the song and the chat to before a message. Resolves to whether that worked. */
  goBackTo(messageId: string): Promise<boolean>;
  /** What restoring each of these tracks to before a message would do. Null if that's not known. */
  trackRestores(messageId: string, edits: readonly TrackEdit[]): Promise<TrackRestore[] | null>;
  /** Resolves to whether that worked. */
  restoreTrack(messageId: string, trackId: string): Promise<boolean>;
  /** What going back took out, until the next request. */
  undone: UndoneRequests | null;
  bringBackUndone(): Promise<boolean>;
  /** What the chat and music models have cost for this song. */
  cost: SessionCost;
  /** Whether the newest message came with the song from somewhere else. The model doesn't get those. */
  isLastOutside: boolean;
  hasOutsideMessages: boolean;
  /** Takes them as the user's own. */
  trustOutsideMessages(): void;
  restoreError: string | null;
  clearRestoreError(): void;
  stop(): void;
  clearError(): void;
}

/** Far more than a whole song with many layers takes. It stops a model that goes in circles. */
export const MAX_REPLY_STEPS = 50;

const PAID_LIMIT_RESULT: Record<string, unknown> = {
  ok: false,
  error: `Composer stopped this before it cost anything, because one request can make at most ${MAX_PAID_CALLS} paid calls. Say what is done and what is left, and ask the user whether to go on. Don't call a paid tool again before they answer.`,
};

const NO_IDS: ReadonlySet<string> = new Set();

/** Why a reply waits for the user to go on with it, or to try again. */
const PAUSES = {
  "cut-off": new Error("This reply was cut off before it was finished."),
  "step-limit": new ChatPausedError(`Composer paused after ${MAX_REPLY_STEPS} steps, so that it doesn’t use more than you want.`),
  "for-message": new ChatPausedError("This reply stopped to make room for your message."),
  length: new ChatPausedError("This reply reached its length limit before it was finished."),
  "content-filter": new Error("The model’s safety filter stopped this reply. Try again, or ask in other words."),
  error: new Error("The model stopped before this reply was finished."),
  empty: new Error("The model didn’t answer."),
};

const hasAnswer = (parts: UIMessage["parts"]) =>
  parts.some((part) => (part.type === "text" ? part.text.trim() !== "" : toolNameOfPart(part) !== null));

const latestStep = ({ parts }: UIMessage) => parts.slice(parts.findLastIndex(({ type }) => type === "step-start") + 1);

export interface UseComposerChatOptions {
  getAudioReferenceConditioningTarget?: () => AudioReferenceConditioningTarget | null;
  /** Always the same function. */
  moveCycleWithBars?: MoveCycleWithBars;
  /** What is selected. A request is about this, unless it is about one clip. */
  contextRefs?: AgentContextRef[];
  /** Whether the user wrote something that the model should read before its next step. */
  isMessageWaiting?: () => boolean;
}

/**
 * Wires `useChat` to the main-process agent over IPC and executes every
 * tool call against the project store (client-side tool pattern).
 */
export function useComposerChat(
  options: UseComposerChatOptions = {},
): ComposerChatHelpers {
  const { store, dispatch, projectGeneration } = useProjectStore();
  const { isStored } = useProjectStoreMeta();
  const getAudioReferenceConditioningTargetRef = useRef(
    options.getAudioReferenceConditioningTarget,
  );
  useLayoutEffect(() => {
    getAudioReferenceConditioningTargetRef.current =
      options.getAudioReferenceConditioningTarget;
  });
  const isMessageWaitingRef = useRef(options.isMessageWaiting);
  useLayoutEffect(() => {
    isMessageWaitingRef.current = options.isMessageWaiting;
  });
  const storeRef = useRef(store);
  useLayoutEffect(() => {
    storeRef.current = store;
  });
  const generationRef = useRef(projectGeneration);
  useLayoutEffect(() => {
    generationRef.current = projectGeneration;
  });

  /** Where the playhead was when the user wrote. The song can play on while the chat works. */
  const playheadBeatRef = useRef<number | null>(null);

  const [outsideIds, setOutsideIds] = useState(NO_IDS);
  const outsideIdsRef = useRef(outsideIds);
  useLayoutEffect(() => {
    outsideIdsRef.current = outsideIds;
  });

  const [chatEndIds, setChatEndIds] = useState(NO_IDS);
  const chatEndIdsRef = useRef(chatEndIds);
  useLayoutEffect(() => {
    chatEndIdsRef.current = chatEndIds;
  });

  const { tries, setTries, resetTries } = useRetryCount();
  const transport = useMemo(
    () =>
      new IpcChatTransport({
        onStepDone: resetTries,
        isOutside: (id) => outsideIdsRef.current.has(id),
        getChatStart: (messages) => chatStartIndex(messages, chatEndIdsRef.current),
        getContext: () =>
          buildCompactProjectContext(resolveProject(storeRef.current), {
            instruments: plugins.names("instrument"),
            effects: plugins.names("effect"),
            playheadBeat: (playheadBeatRef.current ??= audioEngine.getCurrentBeat()),
          }),
      }),
    [resetTries],
  );

  // The song that the current turn belongs to. After a switch, the turn may not touch the new one.
  const turnGenerationRef = useRef(projectGeneration);
  const userTurnRef = useRef(0);
  /** The steps that the reply already had when the user last let it go on. */
  const stepsBeforeTurnRef = useRef(0);
  const paidCallsRef = useRef(0);
  const goesOnFromLengthRef = useRef(false);
  // useChat leaves a step without any content out of its messages, so they still end in the tools before it.
  const wasLatestStepEmptyRef = useRef(false);
  const [pause, setPause] = useState<keyof typeof PAUSES | null>(null);
  const isTurnStale = () => turnGenerationRef.current !== generationRef.current;

  const addToolResultRef = useRef<
    ReturnType<typeof useChat>["addToolResult"] | null
  >(null);

  const chat = useChat({
    transport,
    sendAutomaticallyWhen: (options) => {
      if (isTurnStale() || wasLatestStepEmptyRef.current) return false;
      if (!lastAssistantMessageIsCompleteWithToolCalls(options)) return false;
      // A question to the user comes first, because what they wrote before it can't be the answer.
      if (isMessageWaitingRef.current?.() && !asksUser(options.messages.at(-1))) {
        setPause("for-message");
        return false;
      }
      const isAtLimit = countSteps(options.messages) - stepsBeforeTurnRef.current >= MAX_REPLY_STEPS;
      if (isAtLimit) setPause("step-limit");
      return !isAtLimit;
    },
    // Runs before `sendAutomaticallyWhen`, so a reply that goes on after a tool clears this again.
    onFinish: ({ message, finishReason, isAbort, isError }) => {
      if (isTurnStale()) return;
      const saidMore = hasAnswer(latestStep(message));
      wasLatestStepEmptyRef.current = latestStep(message).length === 0;
      if (saidMore) goesOnFromLengthRef.current = false;
      if (isAbort || isError) setPause(null);
      else if (isEarlyEnd(finishReason)) setPause(finishReason);
      else if (saidMore) setPause(null);
      // What it says still breaks off in the middle.
      else if (goesOnFromLengthRef.current) setPause("length");
      else setPause(hasAnswer(message.parts) ? null : "empty");
    },
    onToolCall: async ({ toolCall }) => {
      const turnGeneration = turnGenerationRef.current;
      const isStale = () => turnGeneration !== generationRef.current;
      await withEditorToolLock(async () => {
        if (isStale()) return;
        const deps: ChatToolDeps = {
          getStore: () => storeRef.current,
          dispatch: (action) => {
            if (isStale()) throw new Error("Another song was opened.");
            dispatchAndRender(dispatch, action);
          },
          getProjectGeneration: () => generationRef.current,
          getUserTurn: () => userTurnRef.current,
          getAudioReferenceConditioningTarget: () =>
            getAudioReferenceConditioningTargetRef.current?.() ?? null,
          moveCycleWithBars: options.moveCycleWithBars,
        };
        const addToolResult = addToolResultRef.current;
        if (!addToolResult) return;
        const { toolName, input } = toolCall;
        const isPaid = isPaidCall(toolName, input);
        if (isPaid) paidCallsRef.current += 1;
        // Picking another model while the tool works doesn't change which one it had.
        const pickedService = getMusicProviderSelectionSnapshot();
        try {
          const result =
            isPaid && paidCallsRef.current > MAX_PAID_CALLS
              ? PAID_LIMIT_RESULT
              : await recordToolChanges(deps, (recordingDeps) =>
                  executeChatTool(toolName, input, recordingDeps),
                );
          if (isStale()) return;
          const reason = serviceReason(toolName, pickedService, result.madeWith);
          void addToolResult({
            tool: toolCall.toolName,
            toolCallId: toolCall.toolCallId,
            output: reason ? { ...result, serviceReason: reason } : result,
          });
        } catch (error) {
          if (isStale()) return;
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

  const { sendMessage, regenerate, stop, clearError, status, messages, error, setMessages } =
    chat;
  const clipId = requestClipId(messages.findLast(({ role }) => role === "user"));
  /** What the last request is about, if it runs again now. */
  const requestRefs = clipId ? clipContextRefs(store.committed, clipId) : options.contextRefs;
  const stopRef = useRef(stop);
  const clearErrorRef = useRef(clearError);
  useLayoutEffect(() => {
    stopRef.current = stop;
    clearErrorRef.current = clearError;
  }, [clearError, stop]);

  useEffect(() => {
    cancelTrackedMusicRequests();
    void stopRef.current();
    playheadBeatRef.current = null;
    // Otherwise the last song's failed reply could go on in this one.
    clearErrorRef.current();
  }, [projectGeneration]);

  const checkpoints = useSongCheckpoints({
    storeRef,
    generationRef,
    dispatch,
    messages,
    setMessages,
    chatEndIds,
    setChatEndIds,
  });
  const { reset: resetCheckpoints, save: saveCheckpoint, forgetUndone, undone } = checkpoints;

  const [cost, setCost] = useSessionCost();

  // The chat is in chat.json, in the project directory.
  // Reload whenever the project session changes (open/new project).
  const projectId = store.committed.id;
  const persistenceKey = `${projectGeneration}:${projectId}`;
  const loadedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (loadedKeyRef.current === persistenceKey) return;
    loadedKeyRef.current = persistenceKey;
    clearPreviewRegistryOnProjectLoad();
    // Otherwise the last song's chat could be saved with this one before its own loads.
    setMessages([]);
    resetCheckpoints(null);
    setCost(NO_COST);
    setPause(null);
    setOutsideIds(NO_IDS);
    setChatEndIds(NO_IDS);
    let cancelled = false;
    void window.composer.chat
      .load()
      .then((stored) => {
        if (cancelled || loadedKeyRef.current !== persistenceKey) return;
        const loaded = stored?.chatId === projectId ? stored : null;
        setOutsideIds(new Set(loaded?.outsideIds));
        const endIds = new Set(loaded?.chatEndIds);
        setChatEndIds(endIds);
        setMessages((loaded?.messages ?? []) as UIMessage[]);
        resetCheckpoints(loaded);
        setCost(loaded?.cost ?? NO_COST);
        const isLastEarlier = endIds.has(loaded?.messages.at(-1)?.id ?? "");
        setPause(loaded?.isReplyUnfinished && !isLastEarlier ? "cut-off" : null);
      })
      .catch(() => {
        if (cancelled) return;
        setMessages([]);
        resetCheckpoints(null);
      });
    return () => {
      cancelled = true;
      // Strict Mode runs this effect twice, and the second run has to load the chat again.
      loadedKeyRef.current = null;
    };
  }, [persistenceKey, projectId, resetCheckpoints, setCost, setMessages]);

  // The SDK can briefly report ready between automatic tool continuations.
  const [turnPending, setTurnPending] = useState(false);
  const isBusy = turnPending || status === "submitted" || status === "streaming";
  const [turnContextRefs, setTurnContextRefs] = useState<AgentContextRef[] | undefined>();
  useChatAutosave({
    songKey: persistenceKey,
    projectGeneration,
    isSongStored: isStored && store.preview === null,
    chatId: projectId,
    messages,
    undone,
    cost,
    isReplyUnfinished: isBusy || pause !== null,
    outsideIds,
    chatEndIds,
  });
  const runTurn = useCallback(
    (
      start: (options: { body: AgentSendBody }) => Promise<void>,
      contextRefs?: AgentContextRef[],
      stepsBefore = 0,
    ) => {
      stepsBeforeTurnRef.current = stepsBefore;
      goesOnFromLengthRef.current = false;
      turnGenerationRef.current = generationRef.current;
      setTurnContextRefs(contextRefs);
      setTurnPending(true);
      setPause(null);
      forgetUndone();
      const body = contextRefs ? { contextRefs } : {};
      void start({ body }).finally(() => setTurnPending(false));
    },
    [forgetUndone],
  );
  const sendChatMessage = useCallback(
    (
      text: string,
      contextRefs?: AgentContextRef[],
      pictures: readonly ChatPicture[] = [],
      playheadBeat = audioEngine.getCurrentBeat(),
      clipId?: string,
    ) => {
      const metadata: RequestMetadata | undefined = clipId ? { clipId } : undefined;
      const id = crypto.randomUUID();
      // Models read pictures better when they come before the words about them.
      const parts: UIMessage["parts"] = [...pictures];
      if (text) parts.push({ type: "text", text });
      saveCheckpoint(id);
      userTurnRef.current += 1;
      paidCallsRef.current = 0;
      playheadBeatRef.current = playheadBeat;
      resetTries();
      runTurn(
        (options) => sendMessage({ id, role: "user", parts, metadata }, options),
        contextRefs,
      );
    },
    [resetTries, runTurn, saveCheckpoint, sendMessage],
  );
  const resume = (contextRefs?: AgentContextRef[], isAutomatic = false) => {
    // What a paused reply already said still counts.
    const isPaused = pause !== null && PAUSES[pause] instanceof ChatPausedError;
    const kept = isPaused ? withoutHalfCalls(messages) : withoutCutOffStep(messages);
    const steps = countSteps(kept);
    // Only the user can let a reply go past its limits.
    if (!isAutomatic) paidCallsRef.current = 0;
    runTurn(
      (options) => {
        goesOnFromLengthRef.current = pause === "length";
        setMessages(kept);
        return sendMessage(undefined, options);
      },
      contextRefs,
      isAutomatic ? Math.min(stepsBeforeTurnRef.current, steps) : steps,
    );
  };

  const connection = useConnectionRetry({
    error,
    messages,
    status,
    isBusy,
    // Tools can use what is selected, so a request about one clip must not go on with another.
    isRequestUnchanged:
      !turnContextRefs?.length ||
      JSON.stringify(turnContextRefs) === JSON.stringify(requestRefs),
    resume: () => resume(turnContextRefs, true),
    tries,
    setTries,
  });

  useEffect(() => {
    setComposerChatBusy(isBusy);
    return () => setComposerChatBusy(false);
  }, [isBusy]);

  const chatStart = chatStartIndex(messages, chatEndIds);
  const currentMessages = useMemo(() => messages.slice(chatStart), [messages, chatStart]);
  const earlierMessages = useMemo(() => messages.slice(0, chatStart), [messages, chatStart]);
  const dismissError = () => {
    setMessages(withoutHalfCalls(messages));
    clearError();
    setPause(null);
  };

  const shownPause = pause && !isBusy ? PAUSES[pause] : undefined;
  return {
    messages: currentMessages,
    earlierMessages,
    chatEndIds,
    startFresh: () => {
      const last = currentMessages.at(-1);
      if (isBusy || checkpoints.isRestoring() || !last) return;
      dismissError();
      setChatEndIds(new Set([...chatEndIds, last.id]));
    },
    undoFreshStart: () => {
      const endId = earlierMessages.at(-1)?.id;
      if (isBusy || checkpoints.isRestoring() || !endId) return;
      setChatEndIds(new Set([...chatEndIds].filter((id) => id !== endId)));
      setMessages(joinMessages(earlierMessages, currentMessages));
    },
    status,
    error: error ?? (pause === "for-message" ? undefined : shownPause),
    stoppedForMessage: pause === "for-message" ? shownPause : undefined,
    isBusy,
    sendChatMessage,
    retryLastTurn: () => {
      paidCallsRef.current = 0;
      runTurn(regenerate, requestRefs);
    },
    resumeReply: () => {
      resetTries();
      resume(requestRefs);
    },
    connection,
    canGoBackTo: (messageId) => checkpoints.ids.has(messageId),
    goBackTo: async (messageId) => {
      const isBack = await checkpoints.goBack(messageId);
      if (isBack) {
        clearError();
        setPause(null);
      }
      return isBack;
    },
    trackRestores: checkpoints.trackRestores,
    restoreTrack: checkpoints.restoreTrack,
    undone,
    isLastOutside: outsideIds.has(currentMessages.at(-1)?.id ?? ""),
    hasOutsideMessages: currentMessages.some(({ id }) => outsideIds.has(id)),
    trustOutsideMessages: () => setOutsideIds(NO_IDS),
    cost,
    bringBackUndone: checkpoints.bringBack,
    restoreError: checkpoints.error,
    clearRestoreError: checkpoints.clearError,
    stop: () => {
      cancelTrackedMusicRequests();
      void stop();
    },
    clearError: dismissError,
  };
}
