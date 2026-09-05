import { useCallback, useEffect, useState } from "react";

import type { AudioStemSeparationTarget } from "@/lib/music/audio-stem-separation-preview";
import { reconcileAudioStemSeparationTarget } from "@/lib/music/audio-stem-separation-target";
import { useProjectStore } from "@/hooks/useProjectStore";

export function useAudioStemSeparationTarget() {
  const { project, dispatch } = useProjectStore();
  const [audioStemSeparationTarget, setAudioStemSeparationTarget] =
    useState<AudioStemSeparationTarget | null>(null);

  const openAudioStemSeparationTarget = useCallback(
    (target: AudioStemSeparationTarget) => {
      setAudioStemSeparationTarget(target);
      dispatch({
        type: "SET_SELECTION",
        selection: {
          ...project.selection,
          trackIds: [target.trackId],
          clipIds: [target.clipId],
        },
      });
    },
    [dispatch, project],
  );

  const clearAudioStemSeparationTarget = useCallback(() => {
    setAudioStemSeparationTarget(null);
  }, []);

  useEffect(() => {
    if (!audioStemSeparationTarget) return;
    const next = reconcileAudioStemSeparationTarget(
      project,
      audioStemSeparationTarget,
    );
    if (next === null) {
      setAudioStemSeparationTarget(null);
    }
  }, [audioStemSeparationTarget, project]);

  return {
    audioStemSeparationTarget,
    openAudioStemSeparationTarget,
    clearAudioStemSeparationTarget,
  };
}
