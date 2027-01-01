"use client";

import { useState } from "react";

import { useArrangementSession } from "@/hooks/useArrangementSession";
import { audioEngine } from "@/lib/audio/audio-engine";
import type { HeardPart } from "@/lib/audio/heard-project";

/** Plays and stops bars of the song for one place that shows them. */
export function usePartPlayer() {
  const { heardPart, hearPart } = useArrangementSession();
  const [ownPart, setOwnPart] = useState<HeardPart | null>(null);
  return {
    /** What was started here and still plays. */
    playing: heardPart !== null && heardPart === ownPart ? heardPart : null,
    play: (part: HeardPart) => {
      setOwnPart(part);
      void hearPart(part);
    },
    stop: () => audioEngine.stop(),
  };
}
