import { useCallback, useEffect, useState } from "react";

import type { AudioStemSeparationTarget } from "@/lib/music/audio-stem-separation-preview";
import { findAudioClipById } from "@/lib/music/inpaint-source-stale";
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
    const clip = findAudioClipById(project, audioStemSeparationTarget.clipId);
    if (
      !clip ||
      clip.trackId !== audioStemSeparationTarget.trackId
    ) {
      setAudioStemSeparationTarget(null);
    }
  }, [audioStemSeparationTarget, project]);

  return {
    audioStemSeparationTarget,
    openAudioStemSeparationTarget,
    clearAudioStemSeparationTarget,
  };
}
