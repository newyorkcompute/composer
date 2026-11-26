"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import type { Project } from "@/lib/project";
import { resolvePianoRollAuditionTrackId } from "@/lib/editor/piano-roll-audition";
import { playbackEngine } from "@/lib/audio/playback-engine";

type UsePianoRollKeyboardAuditionOptions = {
  project: Project;
  selectedClipTrackId: string | null;
};

export function usePianoRollKeyboardAudition({
  project,
  selectedClipTrackId,
}: UsePianoRollKeyboardAuditionOptions) {
  const auditionTrackId = useMemo(
    () => resolvePianoRollAuditionTrackId(project, selectedClipTrackId),
    [project, selectedClipTrackId],
  );

  const [pressedPitch, setPressedPitch] = useState<number | null>(null);
  const activePointerIdRef = useRef<number | null>(null);

  const releaseAudition = useCallback(
    (pitch: number) => {
      if (!auditionTrackId) return;
      playbackEngine.auditionMidiNoteOff(auditionTrackId, pitch);
      setPressedPitch((current) => (current === pitch ? null : current));
    },
    [auditionTrackId],
  );

  const handleKeyPointerDown = useCallback(
    async (pitch: number, event: React.PointerEvent<HTMLDivElement>) => {
      if (!auditionTrackId || event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      activePointerIdRef.current = event.pointerId;
      setPressedPitch(pitch);
      await playbackEngine.auditionMidiNoteOn(auditionTrackId, pitch);
    },
    [auditionTrackId],
  );

  const handleKeyPointerUp = useCallback(
    (pitch: number, event: React.PointerEvent<HTMLDivElement>) => {
      if (!auditionTrackId) return;
      releaseAudition(pitch);
      activePointerIdRef.current = null;
      try {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      } catch {
        // capture may already be cleared when the pointer leaves the window
      }
    },
    [auditionTrackId, releaseAudition],
  );

  const handleKeyPointerCancel = useCallback(
    (pitch: number) => {
      if (activePointerIdRef.current === null) return;
      releaseAudition(pitch);
      activePointerIdRef.current = null;
    },
    [releaseAudition],
  );

  const auditionNoteOn = useCallback(
    async (pitch: number, velocity = 100) => {
      if (!auditionTrackId) return;
      setPressedPitch(pitch);
      await playbackEngine.auditionMidiNoteOn(auditionTrackId, pitch, velocity);
    },
    [auditionTrackId],
  );

  const auditionNoteOff = useCallback(
    (pitch: number) => {
      releaseAudition(pitch);
    },
    [releaseAudition],
  );

  return {
    auditionTrackId,
    auditionEnabled: auditionTrackId !== null,
    pressedPitch,
    handleKeyPointerDown,
    handleKeyPointerUp,
    handleKeyPointerCancel,
    auditionNoteOn,
    auditionNoteOff,
  };
}