"use client";

import { useCallback, useRef, type RefObject } from "react";
import { useFollowPlayhead } from "@/hooks/useFollowPlayhead";
import { useImperativePlayhead } from "@/hooks/useImperativePlayhead";
import { audioEngine } from "@/lib/audio/audio-engine";
import { playingStep, STEP_BEATS } from "@/lib/editor/drum-steps";

/** Lights up the column of the step that is playing. */
export function PlayingStep({
  scrollRef,
  startBeat,
  lengthBeats,
  clipEndBeat,
  stepWidth,
  namesWidth,
}: {
  scrollRef: RefObject<HTMLElement | null>;
  /** Where the beat starts, which can be later than its clip does. */
  startBeat: number;
  /** Length of the beat, which the clip can repeat. */
  lengthBeats: number;
  clipEndBeat: number;
  stepWidth: number;
  /** The names stay in place while the steps scroll under them. */
  namesWidth: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const mapBeat = useCallback(
    (projectBeat: number) => {
      if (!audioEngine.isPlaying()) return null;
      const step = playingStep(projectBeat, { startBeat, lengthBeats }, clipEndBeat);
      return step === null ? null : step * STEP_BEATS;
    },
    [clipEndBeat, lengthBeats, startBeat],
  );
  const pixelsPerBeat = stepWidth / STEP_BEATS;
  useImperativePlayhead(ref, { pixelsPerBeat, mapBeat });
  useFollowPlayhead(scrollRef, { pixelsPerBeat, mapBeat, coveredPx: namesWidth });

  return <div ref={ref} className="editor-playing-step" aria-hidden />;
}
