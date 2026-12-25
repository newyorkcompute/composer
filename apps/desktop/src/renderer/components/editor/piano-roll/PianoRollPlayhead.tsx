"use client";

import { useCallback, useRef, type RefObject } from "react";
import { useFollowPlayhead } from "@/hooks/useFollowPlayhead";
import { useImperativePlayhead } from "@/hooks/useImperativePlayhead";
import { projectBeatToClipBeat } from "@/lib/editor/piano-roll";

export type PianoRollPlayheadProps = {
  scrollRef: RefObject<HTMLElement | null>;
  clipStartBeat: number;
  clipDurationBeats: number;
  pixelsPerBeat: number;
};

export function PianoRollPlayhead({
  scrollRef,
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
  useFollowPlayhead(scrollRef, { pixelsPerBeat, mapBeat });

  return (
    <div
      ref={playheadRef}
      className="editor-playhead"
      aria-hidden
    />
  );
}
