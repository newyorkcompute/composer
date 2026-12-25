"use client";

import { useEffect, useId, useRef } from "react";
import { meterAnimationRunner } from "@composer/ui";
import { audioEngine } from "@/lib/audio/audio-engine";
import { LOGO_SLICES, LogoMotion, logoSlicePath } from "@/lib/ui/logo-motion";

const SLICES = Array.from({ length: LOGO_SLICES }, (_, index) => index);

/**
 * The sliced C. Its slices follow the song like a level meter, low notes at the bottom end, and
 * rest while nothing plays or when the system asks for less motion.
 */
export function ComposerLogo({ className }: { className?: string }) {
  const key = `logo:${useId()}`;
  const slicesRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const motion = new LogoMotion();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    meterAnimationRunner.register(key, (deltaMs) => {
      const bands = reducedMotion.matches ? null : audioEngine.readMixBands(LOGO_SLICES);
      const isMoving = motion.advance(bands, deltaMs);
      motion.lengths.forEach((length, index) => {
        slicesRef.current?.children[index]?.setAttribute("d", logoSlicePath(index, length));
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
    <svg ref={slicesRef} viewBox="9 9 82 82" overflow="visible" aria-hidden className={className}>
      {SLICES.map((index) => (
        <path key={index} fill={`var(--logo-${index})`} d={logoSlicePath(index)} />
      ))}
    </svg>
  );
}
