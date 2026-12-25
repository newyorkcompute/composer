"use client";

import { useEffect, useRef } from "react";
import { clsx } from "clsx";
import { meterAnimationRunner } from "./meter-animation-runner";
import type { MeterFrame, TrackMeterDisplay } from "./meter-levels";

function meterRatio(value: number): string {
  return String(Math.max(0, Math.min(1, value)));
}

function paintMeter(root: HTMLDivElement, display: TrackMeterDisplay): void {
  root.style.setProperty("--meter-left", meterRatio(display.bars[0]));
  root.style.setProperty("--meter-right", meterRatio(display.bars[1]));
  root.style.setProperty("--meter-peak-left", meterRatio(display.peaks[0]));
  root.style.setProperty("--meter-peak-right", meterRatio(display.peaks[1]));
  root.dataset.clippedLeft = String(display.clipped[0]);
  root.dataset.clippedRight = String(display.clipped[1]);
}

/** A left and a right bar, or two standing ones for beside a fader. `readFrame` must keep its identity while the meter stays the same. */
export function LevelMeter({
  meterId,
  readFrame,
  title,
  orientation = "horizontal",
  className,
}: {
  meterId: string;
  readFrame: (deltaMs: number) => MeterFrame;
  title: string;
  orientation?: "horizontal" | "vertical";
  className?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    meterAnimationRunner.register(meterId, (deltaMs) => {
      const { display, active } = readFrame(deltaMs);
      if (rootRef.current && display) paintMeter(rootRef.current, display);
      return active;
    });
    return () => meterAnimationRunner.unregister(meterId);
  }, [meterId, readFrame]);

  return (
    <div
      ref={rootRef}
      className={clsx(
        "editor-level-meter",
        orientation === "vertical" && "editor-output-meter",
        className,
      )}
      title={title}
      aria-hidden
    >
      <div className="editor-level-meter-channel is-left">
        <span className="editor-level-meter-fill" />
        <span className="editor-level-meter-peak" />
      </div>
      <div className="editor-level-meter-channel is-right">
        <span className="editor-level-meter-fill" />
        <span className="editor-level-meter-peak" />
      </div>
    </div>
  );
}
