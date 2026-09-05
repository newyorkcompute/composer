"use client";

import { useSyncExternalStore } from "react";

import type { MusicProgressEvent } from "../../shared/music-progress-schema";
import {
  getMusicProgressStoreSnapshot,
  subscribeMusicProgressStore,
} from "@/lib/music/music-progress-store";

export function useMusicGenerationProgress(): MusicProgressEvent | null {
  return useSyncExternalStore(
    subscribeMusicProgressStore,
    getMusicProgressStoreSnapshot,
    () => null,
  );
}

export function formatMusicProgressLabel(
  progress: MusicProgressEvent | null,
): string | null {
  if (!progress) {
    return null;
  }

  switch (progress.phase) {
    case "connecting":
      return "Connecting to ElevenLabs…";
    case "plan-ready":
      return "Composition plan ready";
    case "metadata-ready":
      return "Song metadata ready";
    case "receiving-audio": {
      const chunks = progress.audioChunkCount ?? 0;
      const bytes = progress.decodedAudioBytes ?? 0;
      const kilobytes = Math.max(1, Math.round(bytes / 1024));
      return `Receiving audio (${chunks} chunks · ${kilobytes} KB)`;
    }
    case "finalizing":
      return "Finalizing audio…";
    case "complete":
      return "Importing audio…";
    default:
      return null;
  }
}
