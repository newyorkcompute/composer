"use client";

import { MusicGenerationError } from "@composer/ai-music/errors";
import { useCallback, useLayoutEffect, useRef, useState } from "react";

import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import {
  generateAudioPreviewFromCompositionPlan,
  type CompositionPlanGenerationFailure,
  type CompositionPlanGenerationResult,
} from "@/lib/music/composition-plan-generation";
import {
  getGenerationChunksFromPlan,
  validateGenerationOnlyPlan,
} from "@composer/desktop/shared/composition-plan-editor-model";
import type { CompositionPlanEditorSourceKind } from "@composer/desktop/shared/composition-plan-editor-model";
import type { CompositionPlan } from "@composer/song/composition-plan";
import {
  cancelMusicRequest,
  invokeMusicPlan,
  isMusicCancelledError,
} from "@/lib/music/music-ipc";

export interface CompositionPlanOperationContext {
  sourceKey: string;
  sourceKind: CompositionPlanEditorSourceKind;
  projectGeneration: number;
}

export interface CompositionPlanSessionIdentity {
  sourceKey: string;
  sourceKind: CompositionPlanEditorSourceKind;
  projectGeneration: number;
}

export type CompositionPlanOperationKind = "generate" | "revise";

export interface UseCompositionPlanGenerationOptions {
  deps: ChatToolDeps;
  audioTarget?: AudioGenerationTarget | null;
  sessionIdentity: CompositionPlanSessionIdentity;
}

export interface UseCompositionPlanGenerationResult {
  busyOperation: CompositionPlanOperationKind | null;
  blockedMessage: string | null;
  statusMessage: string | null;
  providerFailure: CompositionPlanGenerationFailure | null;
  reviseFailure: string | null;
  generate: (
    plan: CompositionPlan,
    context: CompositionPlanOperationContext,
  ) => Promise<CompositionPlanGenerationResult | null>;
  revise: (
    input: {
      prompt: string;
      plan: CompositionPlan;
      context: CompositionPlanOperationContext;
    },
  ) => Promise<CompositionPlan | null>;
  cancel: () => void;
  cancelActiveOperation: () => void;
  clearProviderFailure: () => void;
  clearReviseFailure: () => void;
  clearBlockedMessage: () => void;
  clearStatusMessage: () => void;
}

function operationContextMatchesSession(
  context: CompositionPlanOperationContext,
  session: CompositionPlanSessionIdentity,
): boolean {
  return (
    context.sourceKey === session.sourceKey &&
    context.sourceKind === session.sourceKind &&
    context.projectGeneration === session.projectGeneration
  );
}

export function useCompositionPlanGeneration(
  options: UseCompositionPlanGenerationOptions,
): UseCompositionPlanGenerationResult {
  const [busyOperation, setBusyOperation] =
    useState<CompositionPlanOperationKind | null>(null);
  const [blockedMessage, setBlockedMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [providerFailure, setProviderFailure] =
    useState<CompositionPlanGenerationFailure | null>(null);
  const [reviseFailure, setReviseFailure] = useState<string | null>(null);

  const sessionIdentityRef = useRef(options.sessionIdentity);
  const depsRef = useRef(options.deps);
  const audioTargetRef = useRef(options.audioTarget);
  const operationTokenRef = useRef(0);
  const inFlightRef = useRef<CompositionPlanOperationKind | null>(null);
  const activeRequestIdRef = useRef<string | null>(null);

  useLayoutEffect(() => {
    sessionIdentityRef.current = options.sessionIdentity;
    depsRef.current = options.deps;
    audioTargetRef.current = options.audioTarget;
  }, [options.audioTarget, options.deps, options.sessionIdentity]);

  const isOperationStillCurrent = useCallback(
    (
      operationToken: number,
      context: CompositionPlanOperationContext,
    ): boolean => {
      const session = sessionIdentityRef.current;
      return (
        operationToken === operationTokenRef.current &&
        operationContextMatchesSession(context, session) &&
        depsRef.current.getProjectGeneration() === session.projectGeneration
      );
    },
    [],
  );

  const clearBusyIfCurrent = useCallback(
    (
      operationToken: number,
      kind: CompositionPlanOperationKind,
      requestId: string,
    ): void => {
      if (
        operationToken !== operationTokenRef.current ||
        inFlightRef.current !== kind
      ) {
        return;
      }
      inFlightRef.current = null;
      if (activeRequestIdRef.current === requestId) {
        activeRequestIdRef.current = null;
      }
      setBusyOperation(null);
    },
    [],
  );

  const cancelActiveOperation = useCallback(() => {
    if (!inFlightRef.current) {
      return;
    }
    const requestId = activeRequestIdRef.current;
    if (requestId) {
      cancelMusicRequest(requestId);
    }
  }, []);

  const generate = useCallback(
    async (
      plan: CompositionPlan,
      context: CompositionPlanOperationContext,
    ): Promise<CompositionPlanGenerationResult | null> => {
      if (inFlightRef.current) {
        setBlockedMessage(
          inFlightRef.current === "generate"
            ? "Generation is already in progress."
            : "Finish or stop the plan revision before generating.",
        );
        return null;
      }
      if (!validateGenerationOnlyPlan(plan)) {
        setBlockedMessage("The composition plan is invalid or unsupported.");
        return null;
      }
      if (!operationContextMatchesSession(context, sessionIdentityRef.current)) {
        return null;
      }

      const operationToken = ++operationTokenRef.current;
      const requestId = crypto.randomUUID();
      inFlightRef.current = "generate";
      activeRequestIdRef.current = requestId;
      setBusyOperation("generate");
      setProviderFailure(null);
      setBlockedMessage(null);
      setStatusMessage(null);

      try {
        const result = await generateAudioPreviewFromCompositionPlan(
          {
            compositionPlan: plan,
            audioTarget: audioTargetRef.current,
            syncSections: true,
            requestId,
          },
          depsRef.current,
        );

        if (!isOperationStillCurrent(operationToken, context)) {
          return null;
        }

        if (result.status === "preflight-failed") {
          setBlockedMessage(result.reason);
          return result;
        }
        if (result.status === "cancelled") {
          setStatusMessage(result.reason);
          return result;
        }
        if (result.status === "music-provider-error") {
          setProviderFailure(result);
        }
        return result;
      } finally {
        clearBusyIfCurrent(operationToken, "generate", requestId);
      }
    },
    [clearBusyIfCurrent, isOperationStillCurrent],
  );

  const revise = useCallback(
    async (input: {
      prompt: string;
      plan: CompositionPlan;
      context: CompositionPlanOperationContext;
    }): Promise<CompositionPlan | null> => {
      if (inFlightRef.current) {
        setBlockedMessage(
          inFlightRef.current === "revise"
            ? "Plan revision is already in progress."
            : "Finish or stop generation before revising the plan.",
        );
        return null;
      }
      if (!validateGenerationOnlyPlan(input.plan)) {
        setBlockedMessage("The composition plan is invalid or unsupported.");
        return null;
      }
      if (
        !operationContextMatchesSession(input.context, sessionIdentityRef.current)
      ) {
        return null;
      }

      const operationToken = ++operationTokenRef.current;
      const requestId = crypto.randomUUID();
      inFlightRef.current = "revise";
      activeRequestIdRef.current = requestId;
      setBusyOperation("revise");
      setReviseFailure(null);
      setBlockedMessage(null);
      setStatusMessage(null);

      try {
        const generationChunks = getGenerationChunksFromPlan(input.plan);
        const totalMs = generationChunks.reduce(
          (sum, chunk) => sum + chunk.durationMs,
          0,
        );
        const plan = await invokeMusicPlan(
          {
            prompt: input.prompt.trim(),
            musicLengthMs: Math.max(3000, Math.min(600_000, totalMs)),
            sourceCompositionPlan: {
              chunks: generationChunks,
            },
            projectGeneration: input.context.projectGeneration,
          },
          { requestId },
        );

        if (!isOperationStillCurrent(operationToken, input.context)) {
          return null;
        }

        if (!validateGenerationOnlyPlan(plan)) {
          setReviseFailure("The revised plan from the provider is invalid.");
          return null;
        }
        return plan;
      } catch (error) {
        if (!isOperationStillCurrent(operationToken, input.context)) {
          return null;
        }
        if (isMusicCancelledError(error)) {
          setStatusMessage("Plan revision was stopped.");
        } else if (error instanceof MusicGenerationError) {
          setReviseFailure(error.message);
        } else {
          setReviseFailure(
            error instanceof Error ? error.message : "Plan revision failed.",
          );
        }
        return null;
      } finally {
        clearBusyIfCurrent(operationToken, "revise", requestId);
      }
    },
    [clearBusyIfCurrent, isOperationStillCurrent],
  );

  const cancel = useCallback(() => {
    cancelActiveOperation();
  }, [cancelActiveOperation]);

  return {
    busyOperation,
    blockedMessage,
    statusMessage,
    providerFailure,
    reviseFailure,
    generate,
    revise,
    cancel,
    cancelActiveOperation,
    clearProviderFailure: () => setProviderFailure(null),
    clearReviseFailure: () => setReviseFailure(null),
    clearBlockedMessage: () => setBlockedMessage(null),
    clearStatusMessage: () => setStatusMessage(null),
  };
}
