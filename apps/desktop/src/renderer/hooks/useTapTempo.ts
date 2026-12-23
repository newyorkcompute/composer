"use client";

import { useCallback, useEffect, useRef } from "react";
import { addTap, TAP_PAUSE_MS, tempoFromTaps } from "@/lib/music/tap-tempo";

/**
 * Tempo from tapping along. `onTempo` follows every tap, and `onDone` gets the result once
 * the tapping stops, so that a song that is playing changes tempo only once.
 */
export function useTapTempo({
  onTempo,
  onDone,
}: {
  onTempo: (tempo: number) => void;
  onDone: (tempo: number) => void;
}) {
  const tapsRef = useRef<number[]>([]);
  const timerRef = useRef<number | undefined>(undefined);

  const cancel = useCallback(() => {
    window.clearTimeout(timerRef.current);
    tapsRef.current = [];
  }, []);

  useEffect(() => cancel, [cancel]);

  const finish = () => {
    const tempo = tempoFromTaps(tapsRef.current);
    cancel();
    if (tempo !== null) onDone(tempo);
  };

  const tap = (atMs: number) => {
    window.clearTimeout(timerRef.current);
    tapsRef.current = addTap(tapsRef.current, atMs);
    const tempo = tempoFromTaps(tapsRef.current);
    if (tempo !== null) onTempo(tempo);
    timerRef.current = window.setTimeout(finish, TAP_PAUSE_MS);
  };

  return { tap, finish, cancel };
}
