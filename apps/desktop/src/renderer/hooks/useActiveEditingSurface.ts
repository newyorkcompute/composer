"use client";

import { useSyncExternalStore } from "react";
import {
  getActiveEditingSurface,
  subscribeActiveEditingSurface,
  type EditorEditingSurface,
} from "@/lib/editor/active-editing-surface";

const SERVER_SNAPSHOT: EditorEditingSurface = "arrangement";

export function useActiveEditingSurface(): EditorEditingSurface {
  return useSyncExternalStore(
    subscribeActiveEditingSurface,
    getActiveEditingSurface,
    () => SERVER_SNAPSHOT,
  );
}
