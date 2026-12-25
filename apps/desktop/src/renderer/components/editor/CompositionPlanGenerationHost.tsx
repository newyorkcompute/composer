"use client";

import { useEffect, type ReactNode } from "react";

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
  const { cancel } = generation;

  useEffect(() => cancel, [cancel]);

  return children(generation);
}
