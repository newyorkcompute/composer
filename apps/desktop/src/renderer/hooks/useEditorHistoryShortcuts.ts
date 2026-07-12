"use client";

import { useEffect } from "react";
import {
  domElementToEditorKeyboardNode,
  shouldHandleEditorHistoryKey,
} from "@/lib/editor/editor-history-shortcut";
import { useProjectStore } from "./useProjectStore";

export function useEditorHistoryShortcuts(): void {
  const { dispatch, canUndo, canRedo } = useProjectStore();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const action = shouldHandleEditorHistoryKey({
        key: event.key,
        shiftKey: event.shiftKey,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        repeat: event.repeat,
        target: domElementToEditorKeyboardNode(
          event.target instanceof Element ? event.target : null,
        ),
        canUndo,
        canRedo,
      });
      if (!action) return;

      event.preventDefault();
      dispatch({ type: action === "undo" ? "UNDO" : "REDO" });
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canRedo, canUndo, dispatch]);
}
