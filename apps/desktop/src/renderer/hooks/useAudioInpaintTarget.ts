import { useCallback, useEffect, useState } from "react";

import type { AudioInpaintTarget } from "@/lib/music/audio-inpaint-preview";
import {
  barRangesEqual,
  reconcileAudioInpaintTarget,
} from "@/lib/music/audio-inpaint-target";
import { useProjectStore } from "@/hooks/useProjectStore";

export function useAudioInpaintTarget() {
  const { project, dispatch } = useProjectStore();
  const [audioInpaintTarget, setAudioInpaintTarget] =
    useState<AudioInpaintTarget | null>(null);

  const openAudioInpaintTarget = useCallback((target: AudioInpaintTarget) => {
    setAudioInpaintTarget(target);
    dispatch({
      type: "SET_SELECTION",
      selection: {
        ...project.selection,
        trackIds: [target.trackId],
        clipIds: [target.clipId],
        barRange: target.barRange,
      },
    });
  }, [dispatch, project]);

  const clearAudioInpaintTarget = useCallback(() => {
    setAudioInpaintTarget(null);
  }, []);

  useEffect(() => {
    if (!audioInpaintTarget) return;
    const next = reconcileAudioInpaintTarget(project, audioInpaintTarget);
    if (next === null) {
      setAudioInpaintTarget(null);
      return;
    }
    if (!barRangesEqual(next.barRange, audioInpaintTarget.barRange)) {
      setAudioInpaintTarget(next);
    }
  }, [audioInpaintTarget, project]);

  return {
    audioInpaintTarget,
    openAudioInpaintTarget,
    clearAudioInpaintTarget,
    setAudioInpaintTarget,
  };
}
