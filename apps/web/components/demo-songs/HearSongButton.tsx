"use client";

import { Button } from "@composer/ui/components/button";
import { usePlayer } from "@/components/songs/Player";
import { PlayPauseIcon } from "@/components/songs/PlayPauseIcon";
import { demoPlaylist } from "./songs";

/** Plays the demo songs, one after another, without a scroll down to them. */
export function HearSongButton({ hasSongPages }: { hasSongPages: boolean }) {
  const { current, playback, play, pause } = usePlayer();
  const queue = demoPlaylist(hasSongPages);
  const playedLast = queue.find(({ id }) => id === current?.id);
  const isPlaying = playedLast !== undefined && playback.isPlaying;
  return (
    <Button
      variant="outline"
      size="xl"
      onClick={() => (isPlaying ? pause() : play(playedLast ?? queue[0], { queue }))}
    >
      <PlayPauseIcon isPlaying={isPlaying} />
      {isPlaying ? "Pause" : "Hear a song"}
    </Button>
  );
}
