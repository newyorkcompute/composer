"use client";

import { PauseIcon, PlayIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@composer/ui/components/button";

import { songTime } from "./song-time";
import { useSongPlayback } from "./SongPlayback";

/** The button, the song's wave to move through, and a letter for each comment where it belongs. */
export function SongPlayer({
  title,
  seconds,
  loudness,
  marks,
}: {
  title: string;
  seconds: number;
  loudness: number[];
  marks: { id: string; name: string; seconds: number }[];
}) {
  const { audioRef, isPlaying, second, toggle, moveTo } = useSongPlayback();
  const playedRef = useRef<HTMLDivElement>(null);

  // The audio element reports its time only four times a second, which looks jerky.
  useEffect(() => {
    let frame = 0;
    function follow() {
      const now = audioRef.current?.currentTime ?? 0;
      if (playedRef.current) playedRef.current.style.clipPath = `inset(0 ${100 - (now / seconds) * 100}% 0 0)`;
      if (isPlaying) frame = requestAnimationFrame(follow);
    }
    follow();
    return () => cancelAnimationFrame(frame);
  }, [audioRef, isPlaying, second, seconds]);

  const shape = waveShape(loudness);
  return (
    <div className="flex items-start gap-4 sm:gap-5">
      <Button
        aria-label={isPlaying ? "Pause" : "Play"}
        onClick={toggle}
        className="size-15 rounded-full [&_svg]:size-6! [&_svg]:fill-current"
      >
        {isPlaying ? <PauseIcon /> : <PlayIcon className="ms-0.5" />}
      </Button>
      <div className="min-w-0 flex-1">
        <div className="relative h-16 rounded-sm has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring">
          <Wave shape={shape} className="text-(--color-waveform-ahead)" />
          <div ref={playedRef} className="absolute inset-0" style={{ clipPath: "inset(0 100% 0 0)" }}>
            <Wave shape={shape} />
          </div>
          {/* eslint-disable-next-line no-restricted-syntax -- invisible, over the drawn wave */}
          <input
            type="range"
            aria-label={`Position in ${title}`}
            aria-valuetext={`${songTime(second)} of ${songTime(seconds)}`}
            max={Math.floor(seconds)}
            value={second}
            onChange={(event) => moveTo(event.target.valueAsNumber)}
            className="absolute inset-0 m-0 size-full cursor-pointer opacity-0"
          />
        </div>
        {marks.length > 0 && (
          <div aria-hidden className="relative mt-1.5 h-6">
            {marks.map((mark) => (
              <span
                key={mark.id}
                title={`${mark.name}, ${songTime(mark.seconds)}`}
                style={{ left: `${Math.min(100, (mark.seconds / seconds) * 100)}%` }}
                className="absolute flex size-6 -translate-x-1/2 items-center justify-center rounded-full border border-background bg-secondary text-xs font-medium uppercase"
              >
                {[...mark.name][0]}
              </span>
            ))}
          </div>
        )}
        <div aria-hidden className="mt-1.5 flex justify-between text-sm text-muted-foreground tabular-nums">
          <span>{songTime(second)}</span>
          <span>{songTime(seconds)}</span>
        </div>
      </div>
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
    loudness.map((loud, index) => `${(index * step).toFixed(1)} ${50 + side * Math.max(1, loud / 2)}`);
  return `M${edge(-1).join("L")}L${edge(1).reverse().join("L")}Z`;
}
