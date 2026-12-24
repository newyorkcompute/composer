import { barBeats } from "@composer/desktop/shared/time-signature";
import { useCallback } from "react";
import { useProjectStore } from "@/hooks/useProjectStore";
import { projectEndBeat } from "@/lib/editor/clip-edit";
import { tempoMatchToggle, toggleTempoMatch } from "@/lib/editor/match-loop-tempo";
import type { AudioClip, TrackId } from "@/lib/project";

/** Switches the selected clip between its original speed and the project tempo. */
export function useTempoMatchToggle(
  selected: { clip: AudioClip; trackId: TrackId } | null,
  isEditable: boolean,
) {
  const { project, dispatch } = useProjectStore();
  const { tempo, lengthBars, timeSignature } = project;

  const onToggleTempoMatch = useCallback(() => {
    if (!selected) return;
    const { clip, trackId } = selected;
    const endBeat = projectEndBeat(lengthBars, barBeats(timeSignature));
    dispatch({
      type: "COMMIT_PATCHES",
      patches: [
        {
          type: "replaceAudioClip",
          trackId,
          clipId: clip.id,
          clip: toggleTempoMatch(clip, tempo, endBeat),
        },
      ],
    });
  }, [dispatch, lengthBars, selected, tempo, timeSignature]);

  return {
    tempoToggle: selected && isEditable ? tempoMatchToggle(selected.clip, tempo) : null,
    onToggleTempoMatch,
  };
}
