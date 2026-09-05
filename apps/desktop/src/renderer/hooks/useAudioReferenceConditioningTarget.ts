import { useCallback, useEffect, useState } from "react";

import type { AudioReferenceConditioningTarget } from "@/lib/music/audio-reference-conditioning-preview";
import {
  barRangesEqual,
  reconcileAudioReferenceConditioningTarget,
} from "@/lib/music/audio-reference-conditioning-target";
import { useProjectStore } from "@/hooks/useProjectStore";

export function useAudioReferenceConditioningTarget() {
  const { project, dispatch } = useProjectStore();
  const [audioReferenceConditioningTarget, setAudioReferenceConditioningTarget] =
    useState<AudioReferenceConditioningTarget | null>(null);

  const openAudioReferenceConditioningTarget = useCallback(
    (target: AudioReferenceConditioningTarget) => {
      setAudioReferenceConditioningTarget(target);
      dispatch({
        type: "SET_SELECTION",
        selection: {
          ...project.selection,
          trackIds: [target.trackId],
          clipIds: [target.clipId],
          barRange: target.barRange,
        },
      });
    },
    [dispatch, project],
  );

  const clearAudioReferenceConditioningTarget = useCallback(() => {
    setAudioReferenceConditioningTarget(null);
  }, []);

  useEffect(() => {
    if (!audioReferenceConditioningTarget) return;
    const next = reconcileAudioReferenceConditioningTarget(
      project,
      audioReferenceConditioningTarget,
    );
    if (next === null) {
      setAudioReferenceConditioningTarget(null);
      return;
    }
    if (!barRangesEqual(next.barRange, audioReferenceConditioningTarget.barRange)) {
      setAudioReferenceConditioningTarget(next);
    }
  }, [audioReferenceConditioningTarget, project]);

  return {
    audioReferenceConditioningTarget,
    openAudioReferenceConditioningTarget,
    clearAudioReferenceConditioningTarget,
  };
}
