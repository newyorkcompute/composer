"use client";

import { useEffect } from "react";
import { isBounceActive } from "@/lib/audio/bounce-lock";
import { playbackEngine } from "@/lib/audio/playback-engine";
import {
  domElementToSpaceTransportNode,
  shouldHandleSpaceTransportKey,
} from "@/lib/editor/space-transport-shortcut";
import { useArrangementSession } from "./useArrangementSession";
import { useProjectStore } from "./useProjectStore";

export function useSpaceTransportShortcut(): void {
  const { project } = useProjectStore();
  const { cycleEnabled, cycleRange } = useArrangementSession();

  useEffect(() => {
    playbackEngine.setCycleConfig(cycleEnabled, cycleRange);
  }, [cycleEnabled, cycleRange]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isBounceActive()) return;
      if (
        !shouldHandleSpaceTransportKey({
          key: event.key,
          repeat: event.repeat,
          target: domElementToSpaceTransportNode(
            event.target instanceof Element ? event.target : null,
          ),
        })
      ) {
        return;
      }

      event.preventDefault();
      if (playbackEngine.isPlaying()) {
        playbackEngine.stop();
      } else {
        void playbackEngine.play(project, playbackEngine.getCurrentBeat());
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [project]);
}
