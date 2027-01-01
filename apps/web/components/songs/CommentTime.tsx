"use client";

import { Button } from "@composer/ui/components/button";

import { songTime } from "./song-time";
import { useSongPlayback } from "./SongPlayback";

/** Jumps to the moment that a comment is about. */
export function CommentTime({ seconds }: { seconds: number }) {
  const { moveTo } = useSongPlayback();
  return (
    <Button
      variant="quiet"
      size="sm"
      aria-label={`Go to ${songTime(seconds)}`}
      onClick={() => moveTo(seconds)}
      className="font-normal tabular-nums"
    >
      {songTime(seconds)}
    </Button>
  );
}
