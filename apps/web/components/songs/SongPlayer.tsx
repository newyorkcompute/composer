"use client";

import { PauseIcon, PlayIcon } from "lucide-react";
import { Button } from "@composer/ui/components/button";

import { songTime } from "./song-time";
import { useSongPlayback } from "./SongPlayback";
import { Waveform } from "./Waveform";

/** Seconds that a comment shows under the wave after the song reaches it. */
const COMMENT_SHOWS = 5;

export interface SongMark {
  id: string;
  name: string;
  text: string;
  seconds: number;
}

export function PlayButton({ title }: { title: string }) {
  const { isPlaying, toggle } = useSongPlayback();
  return (
    // The default button sets its own colors, more strongly than a class can.
    <Button
      variant="link"
      aria-label={`${isPlaying ? "Pause" : "Play"} ${title}`}
      onClick={toggle}
      className="size-15 rounded-full bg-(--color-on-cover) text-(--cover-color) hover:bg-(--color-on-cover)/85 sm:size-17 [&_svg]:size-6! [&_svg]:fill-current"
    >
      {isPlaying ? <PauseIcon /> : <PlayIcon className="ms-0.5" />}
    </Button>
  );
}

/** The song's wave to move through, and a letter for each comment where it belongs. */
export function SongWave({
  title,
  seconds,
  loudness,
  marks,
}: {
  title: string;
  seconds: number;
  loudness: number[];
  marks: SongMark[];
}) {
  const { audioRef, isPlaying, second, moveTo } = useSongPlayback();
  const current = isPlaying || second > 0 ? latestMark(marks, second) : undefined;
  return (
    <div>
      <Waveform
        title={title}
        seconds={seconds}
        loudness={loudness}
        playback={{ audioRef, isPlaying, second }}
        onMove={moveTo}
        className="h-21 has-focus-visible:outline-(--color-on-cover) sm:h-32"
        aheadClassName="text-(--color-on-cover-ahead)"
      />
      {/* For a mouse or a finger. The list of comments has the same for the keyboard and for screen readers. */}
      <div aria-hidden>
        {marks.length > 0 && (
          <div className="relative mt-2 h-7">
            {marks.map((mark) => (
              // eslint-disable-next-line no-restricted-syntax -- a letter in a circle, with no other look
              <button
                key={mark.id}
                type="button"
                tabIndex={-1}
                title={`${mark.name}, ${songTime(mark.seconds)}`}
                onClick={() => moveTo(mark.seconds)}
                style={{ left: `${Math.min(100, (mark.seconds / seconds) * 100)}%` }}
                className={`absolute flex size-7 -translate-x-1/2 cursor-pointer items-center justify-center rounded-full border-2 border-(--cover-color) bg-(--color-on-cover) text-xs font-semibold text-(--cover-color) uppercase transition-[scale] hover:z-1 hover:scale-115 motion-reduce:transition-none ${mark === current ? "z-1 scale-115" : ""}`}
              >
                {[...mark.name][0]}
              </button>
            ))}
          </div>
        )}
        <div className="mt-2 flex min-h-10 items-start justify-between gap-4 text-sm">
          <p className="line-clamp-2 min-w-0 wrap-break-word">
            {current && (
              <>
                <span className="font-semibold">{current.name}</span> {current.text}
              </>
            )}
          </p>
          <span className="shrink-0 tabular-nums">
            {songTime(second)} / {songTime(seconds)}
          </span>
        </div>
      </div>
    </div>
  );
}

/** The comment that the song has just reached. */
function latestMark(marks: SongMark[], second: number): SongMark | undefined {
  let latest: SongMark | undefined;
  for (const mark of marks) {
    const age = second - Math.floor(mark.seconds);
    if (age >= 0 && age < COMMENT_SHOWS && (!latest || mark.seconds > latest.seconds)) latest = mark;
  }
  return latest;
}
