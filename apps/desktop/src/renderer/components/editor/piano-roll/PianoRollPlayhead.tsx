"use client";

import { useCallback, useRef } from "react";
import { useImperativePlayhead } from "@/hooks/useImperativePlayhead";
import { projectBeatToClipBeat } from "@/lib/editor/piano-roll";

export type PianoRollPlayheadProps = {
  clipStartBeat: number;
  clipDurationBeats: number;
  pixelsPerBeat: number;
};

export function PianoRollPlayhead({
  clipStartBeat,
  clipDurationBeats,
  pixelsPerBeat,
}: PianoRollPlayheadProps) {
  const playheadRef = useRef<HTMLDivElement>(null);
  const mapBeat = useCallback(
    (projectBeat: number) =>
      projectBeatToClipBeat(projectBeat, clipStartBeat, clipDurationBeats),
    [clipDurationBeats, clipStartBeat],
  );
  useImperativePlayhead(playheadRef, { pixelsPerBeat, mapBeat });

  return (
    <div
      ref={playheadRef}
      className="editor-playhead editor-playhead-piano"
      aria-hidden
    />
  );
}
