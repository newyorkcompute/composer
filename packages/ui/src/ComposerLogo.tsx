"use client";

import { useEffect, useId, useRef } from "react";
import { meterAnimationRunner } from "./meter-animation-runner";
import { LOGO_SLICE_PATHS, LogoSweep } from "./logo-motion";

type ComposerLogoProps = {
  /** `monochrome` takes the color of the text around it. */
  variant?: "color" | "monochrome";
  isPlaying?: boolean;
  className?: string;
};

/**
 * The sliced C. A slow light crosses it while the song plays. It is still and fully lit otherwise,
 * and when the system asks for less motion.
 */
export function ComposerLogo({ variant = "color", isPlaying = false, className }: ComposerLogoProps) {
  const key = `logo:${useId()}`;
  const svgRef = useRef<SVGSVGElement>(null);
  const isPlayingRef = useRef(isPlaying);

  useEffect(() => {
    const sweep = new LogoSweep();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    meterAnimationRunner.register(key, (deltaMs) => {
      const isMoving = sweep.advance(isPlayingRef.current && !reducedMotion.matches, deltaMs);
      sweep.lights.forEach((light, index) => {
        svgRef.current?.children[index]?.setAttribute("opacity", light.toFixed(3));
      });
      return isMoving;
    });
    return () => meterAnimationRunner.unregister(key);
  }, [key]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
    // The runner sleeps while every meter rests.
    meterAnimationRunner.ensureRunning();
  }, [isPlaying]);

  return (
    <svg ref={svgRef} viewBox="9 9 82 82" aria-hidden className={className}>
      {LOGO_SLICE_PATHS.map((path, index) => (
        <path
          key={path}
          fill={variant === "monochrome" ? "currentColor" : `var(--logo-${index})`}
          d={path}
        />
      ))}
    </svg>
  );
}
