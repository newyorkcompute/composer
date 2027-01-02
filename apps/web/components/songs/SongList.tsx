"use client";

import { MessageSquareIcon, PinIcon } from "lucide-react";
import { Avatar } from "@composer/ui/components/avatar";

import type { ListedSong } from "@/lib/songs/songs";

import { CoverPicture } from "./CoverPicture";
import { LikeButton } from "./LikeButton";
import { ProfileLink, SongLink } from "./links";
import { usePlayer, useRefreshedSongs } from "./Player";
import { RoundPlayButton } from "./RoundPlayButton";
import { SharedPicture } from "./SharedPicture";
import { songTime } from "./song-time";
import { Waveform, type WaveformPlayback } from "./Waveform";

/** Songs that play right in the list, one after the other. The player at the bottom has the one that plays. */
export function SongList({
  songs,
  pinnedSong,
  showsArtists = false,
  waits = false,
}: {
  songs: ListedSong[];
  pinnedSong?: string | null;
  showsArtists?: boolean;
  /** Songs can't play or be liked yet, because the viewer's own list is about to replace this one. */
  waits?: boolean;
}) {
  const { current, playback, play, pause } = usePlayer();
  useRefreshedSongs(songs);

  return (
    <ul className="flex flex-col divide-y">
      {songs.map((song) => {
        const isCurrent = song.id === current?.id;
        return (
          <SongRow
            key={song.id}
            song={song}
            isPinned={song.id === pinnedSong}
            showsArtist={showsArtists}
            waits={waits}
            playback={isCurrent ? playback : undefined}
            onToggle={() => (isCurrent && playback.isPlaying ? pause() : play(song, { queue: songs }))}
            onMove={(seconds) => play(song, { from: seconds, queue: songs })}
          />
        );
      })}
    </ul>
  );
}

function SongRow({
  song,
  isPinned,
  showsArtist,
  waits,
  playback,
  onToggle,
  onMove,
}: {
  song: ListedSong;
  isPinned: boolean;
  showsArtist: boolean;
  waits: boolean;
  playback?: WaveformPlayback;
  onToggle: () => void;
  onMove: (seconds: number) => void;
}) {
  return (
    <li className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-4 py-5.5 first:pt-0 sm:grid-cols-[8.25rem_minmax(0,1fr)] sm:gap-x-5">
      <SharedPicture of={`song-${song.id}`}>
        <CoverPicture
          song={song}
          sizes="(min-width: 640px) 132px, 72px"
          className="aspect-square w-full rounded-lg border bg-muted object-cover sm:rounded-xl"
        />
      </SharedPicture>
      <div className="flex min-w-0 flex-col gap-2.5">
        {showsArtist && (
          <ProfileLink
            handle={song.artist.handle}
            className="-my-1 flex min-h-8 items-center gap-2 self-start text-sm font-medium underline-offset-4 hover:underline"
          >
            <Avatar name={song.artist.name} picture={song.artist.picture} className="size-6 text-xs" />
            <span className="min-w-0 wrap-break-word">{song.artist.name}</span>
          </ProfileLink>
        )}
        <div className="flex items-center gap-3">
          <RoundPlayButton title={song.title} isPlaying={playback?.isPlaying ?? false} waits={waits} onClick={onToggle} />
          <div className="min-w-0 flex-1 leading-snug">
            <h2 className="text-lg font-medium wrap-break-word">
              <SongLink id={song.id} className="underline-offset-4 hover:underline">
                {song.title}
              </SongLink>
            </h2>
            <p className="text-sm text-muted-foreground">
              {[song.genre, song.day, song.isListed ? "" : "only with the link"].filter(Boolean).join(", ")}
            </p>
          </div>
          {isPinned && (
            <span className="flex shrink-0 items-center gap-1.5 self-start text-sm text-muted-foreground">
              <PinIcon aria-hidden className="size-3.5" />
              Pinned
            </span>
          )}
        </div>
        <div inert={waits}>
          <Waveform
            title={song.title}
            seconds={song.seconds}
            loudness={song.loudness}
            playback={playback}
            onMove={onMove}
            className="h-13 has-focus-visible:outline-ring"
            aheadClassName="text-(--color-waveform-ahead)"
          />
        </div>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <LikeButton songId={song.id} title={song.title} isLiked={song.isLiked} count={song.likes} quiet waits={waits} />
          <span className="flex items-center gap-1.5 tabular-nums">
            <MessageSquareIcon aria-hidden className="size-4" />
            {song.comments}
            <span className="sr-only">{song.comments === 1 ? "comment" : "comments"}</span>
          </span>
          <span className="ms-auto tabular-nums">
            {playback && `${songTime(playback.second)} / `}
            {songTime(song.seconds)}
          </span>
        </div>
      </div>
    </li>
  );
}
