"use client";

import { useEffect, useId, useRef } from "react";
import { meterAnimationRunner } from "@composer/ui";
import { audioEngine } from "@/lib/audio/audio-engine";
import { LOGO_SLICE_PATHS, LOGO_SLICES, LogoMotion } from "@/lib/ui/logo-motion";

/**
 * The sliced C. Its slices light up with the song, low notes at the bottom end, and stay fully
 * lit while nothing plays or when the system asks for less motion.
 */
export function ComposerLogo({ className }: { className?: string }) {
  const key = `logo:${useId()}`;
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const motion = new LogoMotion();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    meterAnimationRunner.register(key, (deltaMs) => {
      const bands = reducedMotion.matches ? null : audioEngine.readMixBands(LOGO_SLICES);
      const isMoving = motion.advance(bands, deltaMs);
      motion.lights.forEach((light, index) => {
        svgRef.current?.children[index]?.setAttribute("opacity", light.toFixed(3));
      });
      return isMoving;
    });
    // The runner sleeps while every meter rests.
    const unsubscribe = audioEngine.subscribe(({ state }) => {
      if (state === "playing") meterAnimationRunner.ensureRunning();
    });
    return () => {
      unsubscribe();
      meterAnimationRunner.unregister(key);
    };
  }, [key]);

  return (
    <svg ref={svgRef} viewBox="9 9 82 82" aria-hidden className={className}>
      {LOGO_SLICE_PATHS.map((path, index) => (
        <path key={path} fill={`var(--logo-${index})`} d={path} />
      ))}
    </svg>
  );
}
