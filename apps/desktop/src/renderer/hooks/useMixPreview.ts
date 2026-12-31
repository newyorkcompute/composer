"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { audioEngine } from "@/lib/audio/audio-engine";
import { heardProject } from "@/lib/audio/heard-project";
import { withFaderMoved, type ChannelMix, type Project } from "@composer/song";
import { useArrangementSession } from "./useArrangementSession";

/**
 * Plays a fader or a pan knob while it is dragged, over whatever is heard now, such as a part that plays alone. If it
 * goes away before it is let go, its saved value is back.
 */
export function useMixPreview(project: Project, channelId: string) {
  const { clipHeardAsRecorded, heardPart } = useArrangementSession();
  const heardRef = useRef(project);
  const isPlayingRef = useRef(false);
  useLayoutEffect(() => {
    heardRef.current = heardProject(project, { clipHeardAsRecorded, heardPart });
  }, [project, clipHeardAsRecorded, heardPart]);

  const undo = () => {
    if (isPlayingRef.current) audioEngine.applyMix(heardRef.current);
    isPlayingRef.current = false;
  };
  useEffect(
    () => () => {
      if (isPlayingRef.current) audioEngine.applyMix(heardRef.current);
    },
    [],
  );
  return {
    play: (mix: Pick<ChannelMix, "volume" | "pan">) => {
      isPlayingRef.current = true;
      audioEngine.applyMix(withFaderMoved(heardRef.current, channelId, mix));
    },
    /** The last one played is about to be saved. */
    keep: () => {
      isPlayingRef.current = false;
    },
    undo,
  };
}
