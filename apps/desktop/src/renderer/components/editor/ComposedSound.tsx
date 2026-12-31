"use client";

import type { CSSProperties } from "react";

import { useProjectContent } from "@/hooks/useProjectStore";
import { findWrittenAudio } from "@/lib/agent/written-part";
import { resolveTrackAccentColor } from "@/lib/editor/track-accent-color";
import { AudioClipWaveform } from "./AudioClipWaveform";

const LINE_HEIGHT = 32;
/** The line repeats after this distance, so that it can drift by exactly that much forever. */
const LINE_PERIOD = 400;

/** Two waves whose sizes change along the way, so that the line doesn't look regular. */
function lineHeightAt(x: number): number {
  const turn = (x / LINE_PERIOD) * 2 * Math.PI;
  const slow = 0.55 * Math.sin(3 * turn) * (0.6 + 0.4 * Math.sin(turn + 1));
  const quick = 0.4 * Math.sin(5 * turn + 0.8) * (0.5 + 0.5 * Math.sin(turn - 1));
  return LINE_HEIGHT / 2 + 11 * (slow + quick);
}

const LINE_POINTS = Array.from({ length: LINE_PERIOD + 1 }, (_, index) => {
  const x = index * 2;
  return `${x},${lineHeightAt(x).toFixed(2)}`;
}).join(" ");

/** A thin line that drifts while music is made. It swells into the new clip's waveform. */
export function ComposedSound({
  isComposing,
  clipIds,
}: {
  isComposing: boolean;
  clipIds: readonly string[];
}) {
  const { project } = useProjectContent();
  const written = isComposing ? null : findWrittenAudio(project, clipIds);
  if (!isComposing && !written) return null;

  const color = written && (written.clip.color ?? resolveTrackAccentColor(written.track));
  return (
    <div
      className="editor-composed-sound"
      data-ready={written ? "" : undefined}
      style={color ? ({ "--clip-color": color } as CSSProperties) : undefined}
      aria-hidden
    >
      <ComposingLine />
      {written && color && (
        <AudioClipWaveform
          accentColor={color}
          assetPath={written.clip.assetPath}
          sourceOffsetBeats={written.clip.sourceOffsetBeats}
          reversedFromBeats={written.clip.reversedFromBeats}
          timing={written.clip.timing}
          durationBeats={written.clip.durationBeats}
          loopLengthBeats={written.clip.loopLengthBeats}
          tempoBpm={project.tempo}
          gain={written.clip.gain}
          fadeInBeats={written.clip.fadeInBeats}
          fadeOutBeats={written.clip.fadeOutBeats}
          alignment={written.clip.alignment}
        />
      )}
    </div>
  );
}

function ComposingLine() {
  return (
    <div className="editor-composing-line">
      <svg viewBox={`0 0 ${LINE_PERIOD * 2} ${LINE_HEIGHT}`} preserveAspectRatio="none">
        <polyline points={LINE_POINTS} vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
}
