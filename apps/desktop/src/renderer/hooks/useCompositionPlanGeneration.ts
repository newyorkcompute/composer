"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import {
  cancelCompositionPlanGeneration,
  generateAudioPreviewFromCompositionPlan,
  type CompositionPlanGenerationFailure,
  type CompositionPlanGenerationResult,
} from "@/lib/music/composition-plan-generation";
import type { CompositionPlanEditorSourceKind } from "@composer/desktop/shared/composition-plan-editor-model";
import { validateGenerationOnlyPlan } from "@composer/desktop/shared/composition-plan-editor-model";
import type { CompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import {
  invokeMusicPlan,
  isMusicCancelledError,
  MusicGenerationError,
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
  clearProviderFailure: () => void;
  clearReviseFailure: () => void;
  clearBlockedMessage: () => void;
  clearStatusMessage: () => void;
}

function sessionIdentityMatches(
  a: CompositionPlanSessionIdentity,
  b: CompositionPlanSessionIdentity,
): boolean {
  return (
    a.sourceKey === b.sourceKey &&
    a.sourceKind === b.sourceKind &&
    a.projectGeneration === b.projectGeneration
  );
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
  const prevSessionIdentityRef = useRef(options.sessionIdentity);
  const operationTokenRef = useRef(0);
  const inFlightRef = useRef<CompositionPlanOperationKind | null>(null);

  sessionIdentityRef.current = options.sessionIdentity;

  const isOperationStillCurrent = useCallback(
    (
      operationToken: number,
      context: CompositionPlanOperationContext,
    ): boolean => {
      const session = sessionIdentityRef.current;
      return (
        operationToken === operationTokenRef.current &&
        operationContextMatchesSession(context, session) &&
        options.deps.getProjectGeneration() === session.projectGeneration
      );
    },
    [options.deps],
  );

  const clearBusyIfCurrent = useCallback(
    (
      operationToken: number,
      kind: CompositionPlanOperationKind,
    ): void => {
      if (
        operationToken !== operationTokenRef.current ||
        inFlightRef.current !== kind
      ) {
        return;
      }
      inFlightRef.current = null;
      setBusyOperation(null);
    },
    [],
  );

  useEffect(() => {
    const previous = prevSessionIdentityRef.current;
    const next = options.sessionIdentity;
    if (sessionIdentityMatches(previous, next)) {
      return;
    }
    prevSessionIdentityRef.current = next;
    operationTokenRef.current += 1;

    if (inFlightRef.current) {
      cancelCompositionPlanGeneration();
      inFlightRef.current = null;
    }

    setBusyOperation(null);
    setBlockedMessage(null);
    setStatusMessage(null);
    setProviderFailure(null);
    setReviseFailure(null);
  }, [
    options.sessionIdentity.projectGeneration,
    options.sessionIdentity.sourceKey,
    options.sessionIdentity.sourceKind,
  ]);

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
      inFlightRef.current = "generate";
      setBusyOperation("generate");
      setProviderFailure(null);
      setBlockedMessage(null);
      setStatusMessage(null);

      try {
        const result = await generateAudioPreviewFromCompositionPlan(
          {
            compositionPlan: plan,
            audioTarget: options.audioTarget,
            syncSections: true,
          },
          options.deps,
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
        clearBusyIfCurrent(operationToken, "generate");
      }
    },
    [clearBusyIfCurrent, isOperationStillCurrent, options.audioTarget, options.deps],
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
      inFlightRef.current = "revise";
      setBusyOperation("revise");
      setReviseFailure(null);
      setBlockedMessage(null);
      setStatusMessage(null);

      try {
        const totalMs = input.plan.chunks.reduce(
          (sum, chunk) =>
            sum + (chunk.kind === "generation" ? chunk.durationMs : 0),
          0,
        );
        const plan = await invokeMusicPlan({
          prompt: input.prompt.trim(),
          musicLengthMs: Math.max(3000, Math.min(600_000, totalMs)),
          sourceCompositionPlan: {
            chunks: input.plan.chunks.filter((chunk) => chunk.kind === "generation"),
          },
          projectGeneration: input.context.projectGeneration,
        });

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
        clearBusyIfCurrent(operationToken, "revise");
      }
    },
    [clearBusyIfCurrent, isOperationStillCurrent, options.deps],
  );

  const cancel = useCallback(() => {
    cancelCompositionPlanGeneration();
  }, []);

  return {
    busyOperation,
    blockedMessage,
    statusMessage,
    providerFailure,
    reviseFailure,
    generate,
    revise,
    cancel,
    clearProviderFailure: () => setProviderFailure(null),
    clearReviseFailure: () => setReviseFailure(null),
    clearBlockedMessage: () => setBlockedMessage(null),
    clearStatusMessage: () => setStatusMessage(null),
  };
}
