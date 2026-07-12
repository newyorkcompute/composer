"use client";

import { beatToPx, barToPx } from "@/lib/editor/zoom";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { useProjectStore } from "@/hooks/useProjectStore";
import { usePlayback } from "@/hooks/usePlayback";

export function TimelineRuler() {
  const { project } = useProjectStore();
  const { pixelsPerBeat } = useArrangementZoom();
  const { currentBeat } = usePlayback();
  const { beatsPerBar } = project.timeSignature;
  const totalWidth = barToPx(project.lengthBars, beatsPerBar, pixelsPerBeat);
  const bars = Array.from({ length: project.lengthBars }, (_, i) => i);

  return (
    <div className="editor-ruler" style={{ width: totalWidth }} aria-hidden>
      {bars.map((bar) => (
        <div
          key={bar}
          className="editor-ruler-tick"
          style={{ left: barToPx(bar, beatsPerBar, pixelsPerBeat) }}
        >
          <span>{bar + 1}</span>
        </div>
      ))}
      <div
        className="editor-playhead editor-playhead-ruler"
        style={{ left: beatToPx(currentBeat, pixelsPerBeat) }}
      />
    </div>
  );
}
