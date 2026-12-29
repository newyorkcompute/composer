import { useCallback, useEffect, useState } from "react";
import type { ClipId, Project } from "@composer/song";
import { audioEngine } from "@/lib/audio/audio-engine";
import { heardProject, type HeardPart } from "@/lib/audio/heard-project";
import { isRecordActive } from "@/lib/audio/record-lock";

/** Plays some bars once, whatever the cycle is set to, and stops where they end. */
export function useHeardPart(project: Project, clipHeardAsRecorded: ClipId | null) {
  const [heardPart, setHeardPart] = useState<HeardPart | null>(null);

  const hearPart = useCallback(
    async (part: HeardPart) => {
      if (isRecordActive()) return;
      setHeardPart(part);
      audioEngine.setCycleConfig(false, null);
      await audioEngine.play(
        heardProject(project, { clipHeardAsRecorded, heardPart: part }),
        part.startBeat,
      );
      // Playback can fail to start, or be stopped while it loads.
      if (!audioEngine.isPlaying()) {
        setHeardPart((current) => (current === part ? null : current));
      }
    },
    [clipHeardAsRecorded, project],
  );

  const forgetHeardPart = useCallback(() => setHeardPart(null), []);

  useEffect(() => {
    if (!heardPart) return;
    let hasStarted = false;
    return audioEngine.subscribe(({ state, currentBeat }) => {
      if (state === "playing") {
        hasStarted = true;
        if (currentBeat >= heardPart.endBeat) audioEngine.stop();
      } else if (hasStarted) {
        // Also after a jump to another place, from where the whole song plays on.
        setHeardPart(null);
      }
    });
  }, [heardPart]);

  return { heardPart, hearPart, forgetHeardPart };
}
