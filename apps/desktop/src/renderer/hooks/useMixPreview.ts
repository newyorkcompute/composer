"use client";

import { useEffect, useRef } from "react";
import { audioEngine } from "@/lib/audio/audio-engine";
import { withFaderMoved, type ChannelMix, type Project } from "@composer/song";

/** Plays a fader or a pan knob while it is dragged. If it goes away before it is let go, the saved song is back. */
export function useMixPreview(project: Project, channelId: string) {
  const undoRef = useRef<(() => void) | null>(null);
  const undo = () => {
    undoRef.current?.();
    undoRef.current = null;
  };
  useEffect(
    () => () => {
      undoRef.current?.();
    },
    [],
  );
  return {
    play: (mix: Pick<ChannelMix, "volume" | "pan">) => {
      undoRef.current = () => audioEngine.applyMix(project);
      audioEngine.applyMix(withFaderMoved(project, channelId, mix));
    },
    /** The last one played is about to be saved. */
    keep: () => {
      undoRef.current = null;
    },
    undo,
  };
}
