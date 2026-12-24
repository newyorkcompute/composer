"use client";

import { useLayoutEffect, useMemo, useRef } from "react";

import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import type { ProjectStore, StoreAction } from "@composer/song";

export function useStableChatToolDeps(
  store: ProjectStore,
  dispatch: (action: StoreAction) => void,
  projectGeneration: number,
): ChatToolDeps {
  const storeRef = useRef(store);
  const projectGenerationRef = useRef(projectGeneration);

  useLayoutEffect(() => {
    storeRef.current = store;
    projectGenerationRef.current = projectGeneration;
  }, [projectGeneration, store]);

  return useMemo(
    () => ({
      getStore: () => storeRef.current,
      dispatch,
      getProjectGeneration: () => projectGenerationRef.current,
    }),
    [dispatch],
  );
}
