"use client";

import { useId, useState } from "react";
import { inputLevel } from "@/lib/audio/input-level";
import { createMeterReader } from "@/lib/audio/meter-levels";
import { LevelMeter } from "./LevelMeter";

const readInput = () => inputLevel.take();
const isAlwaysLive = () => true;

/** How loud the microphone is, while something has it open. */
export function InputLevelMeter({ className }: { className: string }) {
  const meterId = useId();
  const [readFrame] = useState(() => createMeterReader(readInput, isAlwaysLive));

  return (
    <LevelMeter meterId={meterId} readFrame={readFrame} title="Input level" className={className} />
  );
}
