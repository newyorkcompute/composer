"use client";

import { useCallback, useEffect } from "react";
import type { AudioClip } from "@composer/song";
import { audioEngine } from "@/lib/audio/audio-engine";
import { heardProject } from "@/lib/audio/heard-project";
import { isRecordActive } from "@/lib/audio/record-lock";
import { projectBeatToClipBeat } from "@/lib/editor/piano-roll";
import { useArrangementSession } from "./useArrangementSession";
import { useProjectContent } from "./useProjectStore";

/** Plays one whole take of a clip in the song for now, in place of what the clip plays. */
export function useHearTake(clip: AudioClip) {
  const { project } = useProjectContent();
  const { comparedClip, setComparedClip } = useArrangementSession();
  const heardTake = comparedClip?.clipId === clip.id ? comparedClip.hears : null;

  const hearTake = useCallback(
    (number: number | null) => {
      if (number === null) {
        setComparedClip(null);
        return;
      }
      const compared = { clipId: clip.id, hears: number };
      setComparedClip(compared);
      if (audioEngine.isPlaying() || isRecordActive()) return;
      const beat = audioEngine.getCurrentBeat();
      const isInClip = projectBeatToClipBeat(beat, clip.startBeat, clip.durationBeats) !== null;
      void audioEngine.play(
        heardProject(project, { comparedClip: compared, heardPart: null }),
        isInClip ? beat : clip.startBeat,
      );
    },
    [clip.durationBeats, clip.id, clip.startBeat, project, setComparedClip],
  );

  // Listening ends with the takes, or the clip would keep playing something else than it shows.
  useEffect(() => () => setComparedClip(null), [clip.id, setComparedClip]);

  return { heardTake, hearTake };
}
