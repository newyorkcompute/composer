"use client";

import { useCallback, useRef, type RefObject } from "react";
import type { MidiClip } from "@composer/song";
import { useFollowPlayhead } from "@/hooks/useFollowPlayhead";
import { useImperativePlayhead } from "@/hooks/useImperativePlayhead";
import { audioEngine } from "@/lib/audio/audio-engine";
import { playingStep, STEP_BEATS } from "@/lib/editor/drum-steps";

/** Lights up the column of the step that is playing. */
export function PlayingStep({
  scrollRef,
  clip,
  lengthBeats,
  stepWidth,
  namesWidth,
}: {
  scrollRef: RefObject<HTMLElement | null>;
  clip: Pick<MidiClip, "startBeat" | "durationBeats">;
  /** Length of the beat, which the clip can repeat. */
  lengthBeats: number;
  stepWidth: number;
  /** The names stay in place while the steps scroll under them. */
  namesWidth: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { startBeat, durationBeats } = clip;
  const mapBeat = useCallback(
    (projectBeat: number) => {
      if (!audioEngine.isPlaying()) return null;
      const step = playingStep(projectBeat, { startBeat, durationBeats }, lengthBeats);
      return step === null ? null : step * STEP_BEATS;
    },
    [durationBeats, lengthBeats, startBeat],
  );
  const pixelsPerBeat = stepWidth / STEP_BEATS;
  useImperativePlayhead(ref, { pixelsPerBeat, mapBeat });
  useFollowPlayhead(scrollRef, { pixelsPerBeat, mapBeat, coveredPx: namesWidth });

  return <div ref={ref} className="editor-playing-step" aria-hidden />;
}
