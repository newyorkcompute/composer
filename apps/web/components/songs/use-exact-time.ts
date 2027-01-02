import { useEffect, useEffectEvent } from "react";

import type { WaveformPlayback } from "./Waveform";

/** Draws how far the song has played, from 0 to 1, on every frame. The audio element reports its time only four times a second, which looks jerky. */
export function useExactTime(playback: WaveformPlayback | undefined, seconds: number, draw: (played: number) => void) {
  const { audioRef, isPlaying = false, second } = playback ?? {};
  const onFrame = useEffectEvent(draw);

  useEffect(() => {
    let frame = 0;
    function follow() {
      onFrame((audioRef?.current?.currentTime ?? 0) / seconds);
      if (isPlaying) frame = requestAnimationFrame(follow);
    }
    follow();
    return () => cancelAnimationFrame(frame);
  }, [audioRef, isPlaying, second, seconds]);
}
