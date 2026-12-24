"use client";

import { useEffect, useRef } from "react";
import { meterAnimationRunner, playbackEngine } from "@/lib/audio/playback-engine";
import { spectrumPath } from "@/lib/audio/spectrum-path";

/** The sound that leaves an EQ, drawn live behind its curve. Empty while nothing plays. */
export function EqSpectrum({ channelId, insertId }: { channelId: string; insertId: string }) {
  const pathRef = useRef<SVGPathElement>(null);

  useEffect(() => {
    const key = `spectrum:${insertId}`;
    meterAnimationRunner.register(key, () => {
      const spectrum = playbackEngine.getInsertSpectrum(channelId, insertId);
      pathRef.current?.setAttribute("d", spectrum ? spectrumPath(spectrum) : "");
      return spectrum !== null;
    });
    return () => meterAnimationRunner.unregister(key);
  }, [channelId, insertId]);

  return <path ref={pathRef} className="editor-plot-spectrum" />;
}
