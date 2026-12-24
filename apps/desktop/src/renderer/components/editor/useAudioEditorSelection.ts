import { useMemo } from "react";
import { useProjectStore } from "@/hooks/useProjectStore";
import { isPreviewOnlyClip } from "@composer/song";
import type { AudioClip, TrackId } from "@composer/song";

interface SelectedAudioClipContext {
  clip: AudioClip;
  trackId: TrackId;
  trackName: string;
}

export function useAudioEditorSelection() {
  const { project, store } = useProjectStore();

  const selectedClipContext = useMemo((): SelectedAudioClipContext | null => {
    if (project.selection.clipIds.length !== 1) return null;
    const clipId = project.selection.clipIds[0];
    for (const track of project.tracks) {
      if (track.kind !== "audio") continue;
      const clip = track.clips.find((candidate) => candidate.id === clipId);
      if (clip) {
        return { clip, trackId: track.id as TrackId, trackName: track.name };
      }
    }
    return null;
  }, [project]);

  const selectedClip = selectedClipContext?.clip ?? null;
  const trackId = selectedClipContext?.trackId ?? null;
  const isPreviewClip =
    selectedClip && trackId
      ? isPreviewOnlyClip(store, trackId, selectedClip.id)
      : false;

  return {
    project,
    selectedClipContext,
    selectedClip,
    isPreviewClip,
    isLocked: selectedClip?.locked ?? false,
    isDisabled: !selectedClip,
  };
}
