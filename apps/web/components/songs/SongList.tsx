"use client";

import { MessageSquareIcon, PauseIcon, PinIcon, PlayIcon, SkipForwardIcon } from "lucide-react";
import Image from "next/image";
import { useLayoutEffect, useRef, useState } from "react";
import { Avatar } from "@composer/ui/components/avatar";
import { Button } from "@composer/ui/components/button";

import type { ListedSong } from "@/lib/songs/songs";

import { COVER_PICTURES } from "./covers";
import { LikeButton } from "./LikeButton";
import { ProfileLink, SongLink } from "./links";
import { SharedPicture } from "./SharedPicture";
import { songTime } from "./song-time";
import { usePauseOnLeave } from "./use-pause-on-leave";
import { Waveform, type WaveformPlayback } from "./Waveform";

/** Songs that play right in the list, one after the other. A bar at the bottom has the one that plays. */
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
  const audioRef = useRef<HTMLAudioElement>(null);
  const [started, setStarted] = useState<ListedSong>();
  const [isPlaying, setIsPlaying] = useState(false);
  const [second, setSecond] = useState(0);
  usePauseOnLeave(audioRef);

  const currentId = started?.id;
  const currentIndex = songs.findIndex(({ id }) => id === currentId);
  // A song can drop out of the list while it plays, and still needs its pause button.
  const current = songs[currentIndex] ?? started;
  const next = currentIndex >= 0 ? songs[currentIndex + 1] : undefined;

  /** Starts a song, or goes on with it where it stopped. */
  function play(song: ListedSong, from?: number) {
    const audio = audioRef.current;
    if (!audio) return;
    // The address of the file runs out. Loading again gets a new one.
    if (song.id !== currentId || audio.error) {
      audio.src = `/api/songs/${song.id}/audio`;
      setStarted(song);
      setSecond(0);
    }
    if (from !== undefined) {
      audio.currentTime = from;
      setSecond(Math.floor(from));
    }
    audio.play().catch(() => setIsPlaying(!audio.paused));
  }

  function toggle(song: ListedSong) {
    if (song.id === currentId && isPlaying) audioRef.current?.pause();
    else play(song);
  }

  return (
    <>
      {/* react-doctor-disable-next-line react-doctor/media-has-caption -- the words are on the song's page */}
      <audio
        ref={audioRef}
        preload="none"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onError={() => setIsPlaying(false)}
        onEnded={(event) => {
          if (next) return play(next);
          event.currentTarget.currentTime = 0;
          setSecond(0);
        }}
        onTimeUpdate={(event) => setSecond(Math.floor(event.currentTarget.currentTime))}
      />
      <ul className="flex flex-col divide-y">
        {songs.map((song) => {
          const isCurrent = song.id === currentId;
          return (
            <SongRow
              key={song.id}
              song={song}
              isPinned={song.id === pinnedSong}
              showsArtist={showsArtists}
              waits={waits}
              playback={isCurrent ? { audioRef, isPlaying, second } : undefined}
              onToggle={() => toggle(song)}
              onMove={(seconds) => play(song, seconds)}
            />
          );
        })}
      </ul>
      {current && (
        <PlayerBar
          song={current}
          playback={{ audioRef, isPlaying, second }}
          onToggle={() => toggle(current)}
          onNext={next && (() => play(next))}
          onMove={(seconds) => play(current, seconds)}
        />
      )}
    </>
  );
}

interface PlayControls {
  song: ListedSong;
  onToggle: () => void;
  onMove: (seconds: number) => void;
}

function SongRow({
  song,
  isPinned,
  showsArtist,
  waits,
  playback,
  onToggle,
  onMove,
}: PlayControls & { isPinned: boolean; showsArtist: boolean; waits: boolean; playback?: WaveformPlayback }) {
  return (
    <li className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-4 py-5.5 first:pt-0 sm:grid-cols-[8.25rem_minmax(0,1fr)] sm:gap-x-5">
      <SharedPicture of={`song-${song.id}`}>
        <Image
          src={COVER_PICTURES[song.cover]}
          alt=""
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

function RoundPlayButton({
  title,
  isPlaying,
  waits = false,
  onClick,
}: {
  title: string;
  isPlaying: boolean;
  waits?: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      size="icon"
      className="size-11 rounded-full [&_svg]:fill-current"
      aria-label={`${isPlaying ? "Pause" : "Play"} ${title}`}
      inert={waits}
      onClick={onClick}
    >
      {isPlaying ? <PauseIcon /> : <PlayIcon className="ms-0.5" />}
    </Button>
  );
}

function PlayerBar({
  song,
  playback,
  onToggle,
  onNext,
  onMove,
}: PlayControls & { playback: WaveformPlayback; onNext?: () => void }) {
  // Next.js keeps a page that you leave, but hidden, so a `:has()` in the styles would still find the bar there.
  useLayoutEffect(() => {
    document.body.classList.add("has-song-player");
    return () => document.body.classList.remove("has-song-player");
  }, []);

  return (
    <section
      aria-label="Player"
      className="site-width fixed inset-x-0 bottom-0 z-10 flex h-17 items-center gap-3 border-t bg-(--color-web-raised) sm:gap-4"
    >
      <Image src={COVER_PICTURES[song.cover]} alt="" sizes="44px" className="size-11 rounded-md object-cover" />
      <div className="min-w-0 flex-1 leading-tight sm:max-w-52">
        <SongLink id={song.id} className="block truncate font-medium underline-offset-4 hover:underline">
          {song.title}
        </SongLink>
        <span className="block truncate text-sm text-muted-foreground">{song.artist.name}</span>
      </div>
      <div className="flex items-center gap-1">
        <RoundPlayButton title={song.title} isPlaying={playback.isPlaying} onClick={onToggle} />
        <Button
          variant="ghost"
          size="icon"
          className="size-11 rounded-full [&_svg]:fill-current"
          aria-label="Next song"
          disabled={!onNext}
          onClick={onNext}
        >
          <SkipForwardIcon />
        </Button>
      </div>
      <Waveform
        title={`${song.title}, in the player`}
        seconds={song.seconds}
        loudness={song.loudness}
        playback={playback}
        onMove={onMove}
        className="h-9 flex-1 has-focus-visible:outline-ring max-sm:hidden"
        aheadClassName="text-(--color-waveform-ahead)"
      />
      <span className="text-sm text-muted-foreground tabular-nums max-sm:hidden">
        {songTime(playback.second)} / {songTime(song.seconds)}
      </span>
    </section>
  );
}
