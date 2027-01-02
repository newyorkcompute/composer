"use client";

import { useRef } from "react";
import Image from "next/image";
import googleLogo from "@composer/ui/company-logos/google.svg";
import { CompanyLogo } from "@composer/ui/components/company-logo";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@composer/ui/components/popover";
import { ProfileLink, SongLink } from "@/components/songs/links";
import { usePlayer } from "@/components/songs/Player";
import { PlayPauseIcon } from "@/components/songs/PlayPauseIcon";
import { SharedPicture } from "@/components/songs/SharedPicture";
import { songTime } from "@/components/songs/song-time";
import { useExactTime } from "@/components/songs/use-exact-time";
import type { WaveformPlayback } from "@/components/songs/Waveform";
import { COVER_PICTURES } from "@/components/songs/covers";
import { DEMO_ARTIST, DEMO_SONGS, type DemoSong } from "./songs";

/**
 * Songs to hear on request, one at a time. A song loads only after its first press.
 * With `hasSongPages`, each one links to its page and its artist.
 */
export function DemoSongs({ hasSongPages }: { hasSongPages: boolean }) {
  const { current, playback, play, pause, moveTo } = usePlayer();

  return (
    <section aria-labelledby="demo-songs-title" className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h2 id="demo-songs-title" className="section-title">
          Hear what the models make
        </h2>
        <p className="max-w-[56ch] text-[0.9375rem] leading-6 text-pretty text-muted-foreground">
          Each song came from a short description and lyrics, with a music model you can use in
          Composer.
        </p>
      </div>
      <ul className="demo-songs">
        {DEMO_SONGS.map((demo) => {
          const isCurrent = demo.id === current?.id;
          const song = { ...demo, hasPage: hasSongPages };
          return (
            <SongCard
              key={demo.id}
              song={demo}
              hasPage={hasSongPages}
              playback={isCurrent ? playback : undefined}
              onToggle={() => (isCurrent && playback.isPlaying ? pause() : play(song))}
              onMove={(seconds) => moveTo(song, seconds)}
            />
          );
        })}
      </ul>
    </section>
  );
}

function SongCard({
  song,
  hasPage,
  playback,
  onToggle,
  onMove,
}: {
  song: DemoSong;
  hasPage: boolean;
  /** Only for the song that was played last. */
  playback?: WaveformPlayback;
  onToggle: () => void;
  onMove: (seconds: number) => void;
}) {
  const isPlaying = playback?.isPlaying ?? false;
  return (
    <li className="flex min-w-0 flex-col gap-3">
      <div className="demo-song-cover">
        <SharedPicture of={`song-${song.id}`}>
          <Image
            src={COVER_PICTURES[song.cover]}
            alt=""
            sizes="(min-width: 1176px) 176px, (min-width: 1024px) 15vw, (min-width: 640px) 30vw, 45vw"
          />
        </SharedPicture>
        {/* eslint-disable-next-line no-restricted-syntax -- the whole cover, with no look of its own */}
        <button
          type="button"
          aria-label={`${isPlaying ? "Pause" : "Play"} ${song.title}`}
          onClick={onToggle}
        >
          <span aria-hidden className="demo-song-icon">
            <PlayPauseIcon isPlaying={isPlaying} />
          </span>
        </button>
        {playback && <SongPosition song={song} playback={playback} onMove={onMove} />}
      </div>
      <div className="flex flex-col items-start">
        <h3 className="font-medium">
          {hasPage ? (
            <SongLink
              id={song.id}
              className="-mt-3 inline-block pt-3 underline-offset-4 hover:underline"
            >
              {song.title}
            </SongLink>
          ) : (
            song.title
          )}
        </h3>
        <p className="text-sm text-muted-foreground">
          {song.genre}
          {hasPage && (
            <>
              {" by "}
              <ProfileLink
                handle={DEMO_ARTIST.handle}
                className="-me-3 -mb-3 inline-block pe-3 pb-3 text-foreground underline-offset-4 hover:underline"
              >
                {DEMO_ARTIST.name}
              </ProfileLink>
            </>
          )}
        </p>
        <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
          <CompanyLogo
            company={song.company}
            googleLogo={googleLogo.src}
            className="size-3.5 shrink-0"
          />
          {song.model}
        </p>
        <Popover>
          <PopoverTrigger
            variant="quiet"
            size="xl"
            aria-label={`Lyrics of ${song.title}`}
            className="-ms-3.25 px-3"
          >
            Lyrics
          </PopoverTrigger>
          <PopoverContent align="start" className="p-4">
            <PopoverTitle>{song.title}</PopoverTitle>
            <p className="mt-1 text-sm text-pretty text-muted-foreground">{song.description}</p>
            <p className="mt-3 text-sm leading-6 whitespace-pre-line">{song.lyrics}</p>
          </PopoverContent>
        </Popover>
      </div>
    </li>
  );
}

function SongPosition({
  song,
  playback,
  onMove,
}: {
  song: DemoSong;
  playback: WaveformPlayback;
  onMove: (seconds: number) => void;
}) {
  const { second } = playback;
  const lineRef = useRef<HTMLDivElement>(null);
  useExactTime(playback, song.seconds, (played) => {
    if (lineRef.current) lineRef.current.style.width = `${played * 100}%`;
  });

  return (
    <div className="demo-song-position">
      <div aria-hidden className="demo-song-line">
        <div ref={lineRef} />
      </div>
      <span aria-hidden className="demo-song-time">
        {songTime(second)}
      </span>
      {/* eslint-disable-next-line no-restricted-syntax -- invisible, over the drawn line */}
      <input
        type="range"
        aria-label={`Position in ${song.title}`}
        aria-valuetext={`${songTime(second)} of ${songTime(song.seconds)}`}
        max={song.seconds}
        value={second}
        onChange={(event) => onMove(event.target.valueAsNumber)}
      />
    </div>
  );
}
