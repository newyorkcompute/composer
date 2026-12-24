"use client";

import { useId, useState } from "react";
import { inputLevel } from "@/lib/audio/input-level";
import {
  createMeterBallisticsState,
  meterDisplayFromState,
  updateMeterBallistics,
} from "@/lib/audio/meter-levels";
import { LevelMeter, type MeterFrame } from "./LevelMeter";

function createInputMeter(): (deltaMs: number) => MeterFrame {
  let state = createMeterBallisticsState();
  return (deltaMs) => {
    state = updateMeterBallistics(state, inputLevel.take(), deltaMs);
    return { display: meterDisplayFromState(state), active: true };
  };
}

/** How loud the microphone is, while something has it open. */
export function InputLevelMeter({ className }: { className: string }) {
  const meterId = useId();
  const [readFrame] = useState(createInputMeter);

  return (
    <LevelMeter meterId={meterId} readFrame={readFrame} title="Input level" className={className} />
  );
}
