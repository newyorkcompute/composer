"use client";

import { useCallback, useRef, type RefObject } from "react";
import type { Beat } from "@composer/song";
import { useFollowPlayhead } from "@/hooks/useFollowPlayhead";
import { useImperativePlayhead } from "@/hooks/useImperativePlayhead";
import { projectBeatToClipBeat } from "@/lib/editor/piano-roll";

/** Starts over with every round of a loop, because the takes show one round. */
export function TakesPlayhead({
  scrollRef,
  clipStartBeat,
  clipDurationBeats,
  roundBeats,
  pixelsPerBeat,
  coveredPx,
}: {
  scrollRef: RefObject<HTMLElement | null>;
  clipStartBeat: Beat;
  clipDurationBeats: Beat;
  roundBeats: Beat;
  pixelsPerBeat: number;
  coveredPx: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const mapBeat = useCallback(
    (projectBeat: Beat) => {
      const beat = projectBeatToClipBeat(projectBeat, clipStartBeat, clipDurationBeats);
      return beat === null || beat <= roundBeats ? beat : beat % roundBeats;
    },
    [clipDurationBeats, clipStartBeat, roundBeats],
  );
  useImperativePlayhead(ref, { pixelsPerBeat, mapBeat });
  useFollowPlayhead(scrollRef, { pixelsPerBeat, mapBeat, coveredPx });
  return (
    <div className="editor-takes-playhead" aria-hidden>
      <div ref={ref} className="editor-playhead" />
    </div>
  );
}
