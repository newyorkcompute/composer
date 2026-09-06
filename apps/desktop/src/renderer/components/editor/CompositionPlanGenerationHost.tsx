"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import {
  useCompositionPlanGeneration,
  type CompositionPlanSessionIdentity,
  type UseCompositionPlanGenerationResult,
} from "@/hooks/useCompositionPlanGeneration";

export interface CompositionPlanGenerationHostProps {
  sessionIdentity: CompositionPlanSessionIdentity;
  toolDeps: ChatToolDeps;
  audioTarget?: AudioGenerationTarget | null;
  children: (generation: UseCompositionPlanGenerationResult) => ReactNode;
}

export function CompositionPlanGenerationHost({
  sessionIdentity,
  toolDeps,
  audioTarget,
  children,
}: CompositionPlanGenerationHostProps) {
  const generation = useCompositionPlanGeneration({
    deps: toolDeps,
    audioTarget,
    sessionIdentity,
  });
  const cancelActiveOperationRef = useRef(generation.cancelActiveOperation);

  useLayoutEffect(() => {
    cancelActiveOperationRef.current = generation.cancelActiveOperation;
  }, [generation.cancelActiveOperation]);

  useEffect(() => {
    return () => {
      cancelActiveOperationRef.current();
    };
  }, []);

  return children(generation);
}
