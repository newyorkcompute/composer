"use client";

import { useCallback, useRef, useState } from "react";
import { executeChatTool } from "@/lib/agent/chat-tools";
import { withEditorToolLock } from "@/lib/agent/editor-tool-lock";
import type { ClipId, StoreAction } from "@composer/song";
import { dispatchAndRender } from "./dispatch-and-render";
import { useNoticeToast, type Notice } from "./useNoticeToast";
import { useProjectStore } from "./useProjectStore";
import { useStableChatToolDeps } from "./useStableChatToolDeps";

/** Splits an audio clip into stems on this computer, the way the chat does. */
export function useSplitStems() {
  const { store, dispatch, projectGeneration } = useProjectStore();
  const deps = useStableChatToolDeps(
    store,
    useCallback((action: StoreAction) => dispatchAndRender(dispatch, action), [dispatch]),
    projectGeneration,
  );
  const isSplitting = useRef(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  useNoticeToast("stems", notice, setNotice);

  return useCallback(
    async (clipId: ClipId) => {
      if (isSplitting.current) return;
      isSplitting.current = true;
      setNotice(null);
      try {
        const result = await withEditorToolLock(() =>
          executeChatTool("separateAudioStems", { clipId }, deps),
        );
        const problem = result.error ?? result.message;
        if (typeof problem === "string") setNotice({ kind: "error", message: problem });
      } catch {
        setNotice({ kind: "error", message: "Could not split this clip into stems." });
      } finally {
        isSplitting.current = false;
      }
    },
    [deps],
  );
}
