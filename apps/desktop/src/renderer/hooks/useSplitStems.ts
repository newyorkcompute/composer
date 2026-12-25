"use client";

import { useCallback, useRef } from "react";
import { executeChatTool } from "@/lib/agent/chat-tools";
import { withEditorToolLock } from "@/lib/agent/editor-tool-lock";
import type { ClipId, Project, StoreAction } from "@composer/song";
import { dispatchAndRender } from "./dispatch-and-render";
import { useProjectStore } from "./useProjectStore";
import { useStableChatToolDeps } from "./useStableChatToolDeps";

/** Splits an audio clip into stems on this computer, the way the chat does. */
export function useSplitStems(reportProblem: (text: string, project: Project) => void) {
  const { store, dispatch, projectGeneration } = useProjectStore();
  const deps = useStableChatToolDeps(
    store,
    useCallback((action: StoreAction) => dispatchAndRender(dispatch, action), [dispatch]),
    projectGeneration,
  );
  const isSplitting = useRef(false);

  return useCallback(
    async (clipId: ClipId) => {
      if (isSplitting.current) return;
      isSplitting.current = true;
      try {
        const result = await withEditorToolLock(() =>
          executeChatTool("separateAudioStems", { clipId }, deps),
        );
        const problem = result.error ?? result.message;
        if (typeof problem === "string") reportProblem(problem, deps.getStore().committed);
      } catch {
        reportProblem("Could not split this clip into stems", deps.getStore().committed);
      } finally {
        isSplitting.current = false;
      }
    },
    [deps, reportProblem],
  );
}
