"use client";

import { useId, type CSSProperties } from "react";

import { LOGO_SLICES } from "@composer/ui/logo-motion";
import { useProjectContent } from "@/hooks/useProjectStore";
import { findWrittenAudio } from "@/lib/agent/written-part";
import { resolveTrackAccentColor } from "@/lib/editor/track-accent-color";
import { AudioClipWaveform } from "./AudioClipWaveform";

const BARS = 52;
const BAR_WIDTH = 3;
const HEIGHT = 32;
/** Bars from one hit to the next. */
const HIT_BARS = 8;

/** Four phrases of hits that fade out, so that the row reads as a waveform. */
const BAR_HEIGHTS = Array.from({ length: BARS }, (_, index) => {
  const fade = Math.exp(-(index % HIT_BARS) / 3.5);
  const swell = 0.7 + 0.3 * Math.sin((index / BARS) * Math.PI * 3);
  const grain = 0.75 + 0.25 * Math.sin(index * 2.4);
  return Math.max(BAR_WIDTH, HEIGHT * (0.15 + 0.85 * fade) * swell * grain);
});

/** A waveform in the logo's colors with light passing over it while music is made. The new clip's own replaces it. */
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
      <RainbowWave />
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

function RainbowWave() {
  const gradientId = `composing-wave-${useId()}`;
  return (
    <svg height={HEIGHT}>
      <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1="0" x2="100%">
        {Array.from({ length: LOGO_SLICES }, (_, index) => (
          <stop
            key={index}
            offset={index / (LOGO_SLICES - 1)}
            stopColor={`var(--logo-${index})`}
          />
        ))}
      </linearGradient>
      <g fill={`url(#${gradientId})`}>
        {BAR_HEIGHTS.map((height, index) => (
          <rect
            key={index}
            x={`${((index + 0.5) / BARS) * 100}%`}
            y={(HEIGHT - height) / 2}
            width={BAR_WIDTH}
            height={height}
            rx={BAR_WIDTH / 2}
            style={{ "--bar": index } as CSSProperties}
          />
        ))}
      </g>
    </svg>
  );
}
