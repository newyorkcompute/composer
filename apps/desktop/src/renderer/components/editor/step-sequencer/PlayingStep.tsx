"use client";

import { useCallback, useRef, type RefObject } from "react";
import { useFollowPlayhead } from "@/hooks/useFollowPlayhead";
import { useImperativePlayhead } from "@/hooks/useImperativePlayhead";
import { audioEngine } from "@/lib/audio/audio-engine";
import { playingStep, STEP_BEATS, type StepGrid } from "@/lib/editor/drum-steps";

/** Lights up the column of the step that is playing. */
export function PlayingStep({
  scrollRef,
  grid,
  clipDurationBeats,
  stepWidth,
  namesWidth,
}: {
  scrollRef: RefObject<HTMLElement | null>;
  grid: StepGrid;
  clipDurationBeats: number;
  stepWidth: number;
  /** The names stay in place while the steps scroll under them. */
  namesWidth: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { startBeat, lengthBeats } = grid;
  const mapBeat = useCallback(
    (projectBeat: number) => {
      if (!audioEngine.isPlaying()) return null;
      const step = playingStep(projectBeat, { startBeat, lengthBeats }, clipDurationBeats);
      return step === null ? null : step * STEP_BEATS;
    },
    [clipDurationBeats, lengthBeats, startBeat],
  );
  const pixelsPerBeat = stepWidth / STEP_BEATS;
  useImperativePlayhead(ref, { pixelsPerBeat, mapBeat });
  useFollowPlayhead(scrollRef, { pixelsPerBeat, mapBeat, coveredPx: namesWidth });

  return <div ref={ref} className="editor-playing-step" aria-hidden />;
}
