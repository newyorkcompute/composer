import { useCallback, useEffect, useState } from "react";
import type { Beat, Project } from "@composer/song";
import { audioEngine } from "@/lib/audio/audio-engine";
import { heardProject, type ComparedClip, type HeardPart } from "@/lib/audio/heard-project";
import { isRecordActive } from "@/lib/audio/record-lock";

/** Plays some bars once, whatever the cycle is set to, and stops where they end. */
export function useHeardPart(project: Project, comparedClip: ComparedClip | null) {
  const [heardPart, setHeardPart] = useState<HeardPart | null>(null);

  const hearPart = useCallback(
    async (part: HeardPart, compared = comparedClip) => {
      if (isRecordActive()) return;
      setHeardPart(part);
      audioEngine.setCycleConfig(false, null);
      await audioEngine.play(
        heardProject(project, { comparedClip: compared, heardPart: part }),
        part.startBeat,
      );
      // Playback can fail to start, or be stopped while it loads.
      if (!audioEngine.isPlaying()) {
        setHeardPart((current) => (current === part ? null : current));
      }
    },
    [comparedClip, project],
  );

  const forgetHeardPart = useCallback(() => setHeardPart(null), []);

  /**
   * Moves the playhead. From a part that plays, the whole song plays on from there. Not while
   * recording, or what is recorded would end up away from the music it was played to.
   */
  const seek = useCallback(
    (beat: Beat) => {
      if (isRecordActive()) return;
      if (heardPart) {
        setHeardPart(null);
        audioEngine.loadProject(heardProject(project, { comparedClip, heardPart: null }));
      }
      audioEngine.seek(beat);
    },
    [comparedClip, heardPart, project],
  );

  useEffect(() => {
    if (!heardPart) return;
    let hasStarted = false;
    return audioEngine.subscribe(({ state }) => {
      if (state === "playing") hasStarted = true;
      else if (hasStarted) setHeardPart(null);
    });
  }, [heardPart]);

  return { heardPart, hearPart, forgetHeardPart, seek };
}
