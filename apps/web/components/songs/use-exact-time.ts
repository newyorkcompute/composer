import { useEffect, useEffectEvent } from "react";

import type { WaveformPlayback } from "./Waveform";

/** Draws the position on every frame. The audio element reports its time only four times a second, which looks jerky. */
export function useExactTime(playback: WaveformPlayback | undefined, draw: (seconds: number) => void) {
  const { audioRef, isPlaying = false, second } = playback ?? {};
  const onTime = useEffectEvent(draw);

  useEffect(() => {
    let frame = 0;
    function follow() {
      onTime(audioRef?.current?.currentTime ?? 0);
      if (isPlaying) frame = requestAnimationFrame(follow);
    }
    follow();
    return () => cancelAnimationFrame(frame);
  }, [audioRef, isPlaying, second]);
}
