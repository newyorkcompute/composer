import { SkipForwardIcon } from "lucide-react";
import { Button } from "@composer/ui/components/button";

import { CoverPicture } from "./CoverPicture";
import { SongLink } from "./links";
import type { Player, PlayerSong } from "./Player";
import { RoundPlayButton } from "./RoundPlayButton";
import { songTime } from "./song-time";
import { Waveform } from "./Waveform";

/** Along the bottom of every page, from the first song that someone plays. */
export function PlayerBar({ song, player }: { song: PlayerSong; player: Player }) {
  const { playback, play, pause, playNext } = player;
  const { id, title, artist, seconds, loudness, hasPage = true } = song;
  return (
    <section
      aria-label="Player"
      className="song-player site-width fixed inset-x-0 bottom-0 z-10 flex h-17 items-center gap-3 border-t bg-(--color-web-raised) sm:gap-4"
    >
      <CoverPicture song={song} sizes="44px" className="size-11 rounded-md object-cover" />
      <div className="min-w-0 flex-1 leading-tight sm:max-w-52">
        {hasPage ? (
          <SongLink id={id} className="block truncate font-medium underline-offset-4 hover:underline">
            {title}
          </SongLink>
        ) : (
          <span className="block truncate font-medium">{title}</span>
        )}
        <span className="block truncate text-sm text-muted-foreground">{artist.name}</span>
      </div>
      <div className="flex items-center gap-1">
        <RoundPlayButton
          title={title}
          isPlaying={playback.isPlaying}
          onClick={() => (playback.isPlaying ? pause() : play(song))}
        />
        <Button
          variant="ghost"
          size="icon"
          className="size-11 rounded-full [&_svg]:fill-current"
          aria-label="Next song"
          disabled={!playNext}
          onClick={playNext}
        >
          <SkipForwardIcon />
        </Button>
      </div>
      <Waveform
        title={`${title}, in the player`}
        seconds={seconds}
        loudness={loudness}
        playback={playback}
        onMove={(to) => play(song, { from: to })}
        className="h-9 flex-1 has-focus-visible:outline-ring max-sm:hidden"
        aheadClassName="text-(--color-waveform-ahead)"
      />
      <span className="text-sm text-muted-foreground tabular-nums max-sm:hidden">
        {songTime(playback.second)} / {songTime(seconds)}
      </span>
    </section>
  );
}
