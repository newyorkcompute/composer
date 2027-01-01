import { useEffect, useRef, type RefObject } from "react";
import { cn } from "@composer/ui/lib/utils";

import { songTime } from "./song-time";

export interface WaveformPlayback {
  audioRef: RefObject<HTMLAudioElement | null>;
  isPlaying: boolean;
  second: number;
}

/** A song's wave, filled as far as it has played. Move through the song by pressing or dragging it. */
export function Waveform({
  title,
  seconds,
  loudness,
  playback,
  onMove,
  className,
  aheadClassName,
}: {
  title: string;
  seconds: number;
  loudness: number[];
  /** Left out while another song plays, which shows this one at its start. */
  playback?: WaveformPlayback;
  onMove: (seconds: number) => void;
  className?: string;
  /** The color of what is still to come. */
  aheadClassName: string;
}) {
  const { audioRef, isPlaying = false, second = 0 } = playback ?? {};
  const playedRef = useRef<HTMLDivElement>(null);

  // The audio element reports its time only four times a second, which looks jerky.
  useEffect(() => {
    let frame = 0;
    function follow() {
      const now = audioRef?.current?.currentTime ?? 0;
      if (playedRef.current) playedRef.current.style.clipPath = `inset(0 ${100 - (now / seconds) * 100}% 0 0)`;
      if (isPlaying) frame = requestAnimationFrame(follow);
    }
    follow();
    return () => cancelAnimationFrame(frame);
  }, [audioRef, isPlaying, second, seconds]);

  const shape = waveShape(loudness);
  return (
    <div className={cn("relative rounded-sm has-focus-visible:outline-2 has-focus-visible:outline-offset-2", className)}>
      <Wave shape={shape} className={aheadClassName} />
      {playback && (
        <div ref={playedRef} className="absolute inset-0" style={{ clipPath: "inset(0 100% 0 0)" }}>
          <Wave shape={shape} />
        </div>
      )}
      {/* eslint-disable-next-line no-restricted-syntax -- invisible, over the drawn wave */}
      <input
        type="range"
        aria-label={`Position in ${title}`}
        aria-valuetext={`${songTime(second)} of ${songTime(seconds)}`}
        max={Math.floor(seconds)}
        value={second}
        onChange={(event) => onMove(event.target.valueAsNumber)}
        className="absolute inset-0 m-0 size-full cursor-pointer opacity-0"
      />
    </div>
  );
}

function Wave({ shape, className }: { shape: string; className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 1000 100"
      preserveAspectRatio="none"
      fill="currentColor"
      className={`absolute inset-0 size-full ${className ?? ""}`}
    >
      <path d={shape} />
    </svg>
  );
}

/** One outline, as tall as the song is loud. A silent part keeps a thin line. */
function waveShape(loudness: number[]): string {
  const step = 1000 / Math.max(1, loudness.length - 1);
  const edge = (side: 1 | -1) =>
    loudness.map((loud, index) => `${Math.round(index * step)} ${50 + side * Math.max(1, loud / 2)}`);
  // Pairs after the first are lines, without an `L` before each.
  return `M${[...edge(-1), ...edge(1).reverse()].join(" ")}Z`;
}
