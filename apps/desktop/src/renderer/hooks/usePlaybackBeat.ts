"use client";

import { useEffect, useState } from "react";
import { playbackEngine } from "@/lib/audio/playback-engine";

/** Subscribes to playback position updates for playhead rendering only. */
export function usePlaybackBeat(): number {
  const [currentBeat, setCurrentBeat] = useState(() => playbackEngine.getCurrentBeat());

  useEffect(() => {
    return playbackEngine.subscribe((snapshot) => {
      setCurrentBeat(snapshot.currentBeat);
    });
  }, []);

  return currentBeat;
}
