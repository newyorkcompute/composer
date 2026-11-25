"use client";

import { useSyncExternalStore } from "react";
import {
  getTrackReorderPreviewSnapshot,
  subscribeTrackReorderPreview,
} from "@/lib/editor/track-reorder-ui-store";

export function useTrackReorderPreview() {
  return useSyncExternalStore(
    subscribeTrackReorderPreview,
    getTrackReorderPreviewSnapshot,
    getTrackReorderPreviewSnapshot,
  );
}
