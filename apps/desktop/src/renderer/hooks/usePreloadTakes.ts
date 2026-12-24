"use client";

import { useEffect } from "react";
import { playbackEngine } from "@/lib/audio/playback-engine";
import { activeTakeFit, selectClipTake, type AudioClip, type ClipTake } from "@composer/song";

/**
 * Loads the selected clip's other takes ahead of time, so switching is instant while
 * the song plays. The takes next to the playing one come first, in case they do not
 * all fit in memory.
 */
export function usePreloadTakes(clip: AudioClip | null): void {
  useEffect(() => {
    if (!clip) {
      playbackEngine.preloadTakes([]);
      return;
    }
    const playing = activeTakeFit(clip).number;
    const distance = (take: ClipTake) => Math.abs(take.number - playing);
    playbackEngine.preloadTakes(
      [...(clip.otherTakes ?? [])]
        .sort((a, b) => distance(a) - distance(b))
        .map(({ number }) => selectClipTake(clip, number)),
    );
  }, [clip]);
  useEffect(() => () => playbackEngine.preloadTakes([]), []);
}
