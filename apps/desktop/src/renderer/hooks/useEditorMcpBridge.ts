"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

import type { McpToolCallRequest } from "../../shared/mcp";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { withEditorToolLock } from "@/lib/agent/editor-tool-lock";
import { executeEditorControl } from "@/lib/agent/execute-editor-control";
import { dispatchAndRender } from "@/hooks/dispatch-and-render";
import { useProjectStore, useProjectStoreMeta } from "@/hooks/useProjectStore";
import {
  beginEditorControlBusy,
  endEditorControlBusy,
} from "@/lib/preview/composer-chat-activity";
import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import type { AudioStemSeparationTarget } from "@/lib/music/audio-stem-separation-preview";

export interface EditorMcpBridgeOptions {
  audioStemSeparationTarget: AudioStemSeparationTarget | null;
  audioReferenceConditioningTarget: AudioReferenceConditioningTarget | null;
}

/**
 * Subscribes the open editor to MCP tool calls from the main process and
 * runs them on the same lock as Composer chat.
 */
export function useEditorMcpBridge(options: EditorMcpBridgeOptions): void {
  const { store, dispatch, projectGeneration } = useProjectStore();
  const { projectSessionReady } = useProjectStoreMeta();
  const storeRef = useRef(store);
  const dispatchRef = useRef(dispatch);
  const generationRef = useRef(projectGeneration);
  const stemTargetRef = useRef(options.audioStemSeparationTarget);
  const referenceTargetRef = useRef(options.audioReferenceConditioningTarget);

  useLayoutEffect(() => {
    storeRef.current = store;
    dispatchRef.current = dispatch;
    generationRef.current = projectGeneration;
    stemTargetRef.current = options.audioStemSeparationTarget;
    referenceTargetRef.current = options.audioReferenceConditioningTarget;
  });

  useEffect(() => {
    // Recovery replaces the empty startup project. Accepting calls before
    // that would report success against state that is about to be discarded.
    if (!projectSessionReady) return;

    const unsubscribe = window.composer.mcp.onToolCall((request) => {
      beginEditorControlBusy();
      void withEditorToolLock(() =>
        runEditorMcpCall(request, {
          getStore: () => storeRef.current,
          dispatch: (action) => dispatchAndRender(dispatchRef.current, action),
          getProjectGeneration: () => generationRef.current,
          getAudioStemSeparationTarget: () => stemTargetRef.current,
          getAudioReferenceConditioningTarget: () =>
            referenceTargetRef.current,
        }),
      )
        .finally(() => {
          endEditorControlBusy();
        })
        .catch(() => undefined);
    });
    void window.composer.mcp.setReady(true);
    return () => {
      void window.composer.mcp.setReady(false);
      unsubscribe();
    };
  }, [projectSessionReady]);
}

async function runEditorMcpCall(
  request: McpToolCallRequest,
  deps: ChatToolDeps,
): Promise<void> {
  try {
    const output = await executeEditorControl(
      request.name,
      request.arguments,
      deps,
    );
    await window.composer.mcp.complete({
      id: request.id,
      ok: true,
      output,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Tool execution failed.";
    await window.composer.mcp.complete({
      id: request.id,
      ok: false,
      errorText: message.slice(0, 4_000),
    });
  }
}
