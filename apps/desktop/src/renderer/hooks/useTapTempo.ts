"use client";

import { useEffect, useRef, useState } from "react";
import { addTap, TAP_PAUSE_MS, tempoFromTaps } from "@/lib/music/tap-tempo";

/**
 * Tempo from tapping along. `tempo` follows every tap, and `onDone` gets the result once
 * the tapping stops, so that a song that is playing changes tempo only once.
 */
export function useTapTempo(onDone: (tempo: number) => void) {
  const [tempo, setTempo] = useState<number | null>(null);
  const tapsRef = useRef<number[]>([]);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  const cancel = () => {
    window.clearTimeout(timerRef.current);
    tapsRef.current = [];
    setTempo(null);
  };

  const finish = () => {
    const tapped = tempoFromTaps(tapsRef.current);
    cancel();
    if (tapped !== null) onDone(tapped);
  };

  const tap = (atMs: number) => {
    window.clearTimeout(timerRef.current);
    tapsRef.current = addTap(tapsRef.current, atMs);
    setTempo(tempoFromTaps(tapsRef.current));
    timerRef.current = window.setTimeout(finish, TAP_PAUSE_MS);
  };

  return { tempo, tap, finish, cancel };
}
