"use client";

import { useEffect } from "react";
import { isBounceActive } from "@/lib/audio/bounce-lock";
import { isRecordActive, requestRecordStop } from "@/lib/audio/record-lock";
import { resolveTransportPlayStartBeat } from "@/lib/audio/playback-cycle";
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
      if (isRecordActive()) {
        requestRecordStop();
        return;
      }
      if (playbackEngine.isPlaying()) {
        playbackEngine.stop();
      } else {
        const fromBeat = resolveTransportPlayStartBeat(
          playbackEngine.getCurrentBeat(),
          cycleEnabled,
          cycleRange,
        );
        void playbackEngine.play(project, fromBeat);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [project, cycleEnabled, cycleRange]);
}
