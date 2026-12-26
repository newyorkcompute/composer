"use client";

import { useId, type CSSProperties } from "react";

import { LOGO_SLICES } from "@composer/ui/logo-motion";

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

/** A waveform in the logo's colors with light passing over it, for as long as music is being made. */
export function ComposingWave() {
  const gradientId = `composing-wave-${useId()}`;
  return (
    <div className="editor-composing-wave" aria-hidden>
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
    </div>
  );
}
