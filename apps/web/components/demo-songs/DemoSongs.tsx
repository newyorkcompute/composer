"use client";

import { useEffect, useRef, useState } from "react";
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
import { SharedPicture } from "@/components/songs/SharedPicture";
import { songTime } from "@/components/songs/song-time";
import { DEMO_ARTIST, DEMO_SONGS, type DemoSong } from "./songs";

/**
 * Songs to hear on request, one at a time. A song loads only after its first press.
 * With `hasSongPages`, each one links to its page and its artist.
 */
export function DemoSongs({ hasSongPages }: { hasSongPages: boolean }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [current, setCurrent] = useState<DemoSong>();
  const [isPlaying, setIsPlaying] = useState(false);
  const [seconds, setSeconds] = useState(0);

  // The audio element reports its time only four times a second, which looks jerky.
  useEffect(() => {
    if (!isPlaying) return;
    let frame = requestAnimationFrame(function follow() {
      if (audioRef.current) setSeconds(audioRef.current.currentTime);
      frame = requestAnimationFrame(follow);
    });
    return () => cancelAnimationFrame(frame);
  }, [isPlaying]);

  function togglePlaying(song: DemoSong) {
    const audio = audioRef.current;
    if (!audio) return;
    if (song !== current) {
      audio.src = song.url;
      setCurrent(song);
      setSeconds(0);
    } else if (isPlaying) {
      audio.pause();
      return;
    } else if (audio.error) {
      // After a failed load, only this makes it ask for the song again.
      audio.load();
    }
    // It fails when the song can't load, or when another one is picked before it starts.
    audio.play().catch(() => setIsPlaying(!audio.paused && !audio.error));
  }

  function moveTo(position: number) {
    if (audioRef.current) audioRef.current.currentTime = position;
    setSeconds(position);
  }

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
      {/* react-doctor-disable-next-line react-doctor/media-has-caption -- the words are under Lyrics */}
      <audio
        ref={audioRef}
        preload="none"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onError={() => setIsPlaying(false)}
        onEnded={() => moveTo(0)}
      />
      <ul className="demo-songs">
        {DEMO_SONGS.map((song) => (
          <SongCard
            key={song.id}
            song={song}
            hasPage={hasSongPages}
            isPlaying={isPlaying && song === current}
            seconds={song === current ? seconds : undefined}
            onToggle={() => togglePlaying(song)}
            onMove={moveTo}
          />
        ))}
      </ul>
    </section>
  );
}

function SongCard({
  song,
  hasPage,
  isPlaying,
  seconds,
  onToggle,
  onMove,
}: {
  song: DemoSong;
  hasPage: boolean;
  isPlaying: boolean;
  /** Only for the song that was played last. */
  seconds?: number;
  onToggle: () => void;
  onMove: (seconds: number) => void;
}) {
  return (
    <li className="flex min-w-0 flex-col gap-3">
      <div className="demo-song-cover">
        <SharedPicture of={`song-${song.id}`}>
          <Image
            src={song.cover}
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
            <ButtonIcon path="M4 2.5v11l9.5-5.5z" isShown={!isPlaying} />
            <ButtonIcon path="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z" isShown={isPlaying} />
          </span>
        </button>
        {seconds !== undefined && (
          <div className="demo-song-position">
            <div aria-hidden className="demo-song-line">
              <div style={{ width: `${(seconds / song.seconds) * 100}%` }} />
            </div>
            <span aria-hidden className="demo-song-time">
              {songTime(seconds)}
            </span>
            {/* eslint-disable-next-line no-restricted-syntax -- invisible, over the drawn line */}
            <input
              type="range"
              aria-label={`Position in ${song.title}`}
              aria-valuetext={`${songTime(seconds)} of ${songTime(song.seconds)}`}
              max={song.seconds}
              value={Math.floor(seconds)}
              onChange={(event) => onMove(event.target.valueAsNumber)}
            />
          </div>
        )}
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

/** Both icons stay in one place, so that they fade into each other. */
function ButtonIcon({ path, isShown }: { path: string; isShown: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="currentColor"
      className="size-4 [grid-area:1/1] transition-[opacity,filter,scale] duration-300 ease-[cubic-bezier(0.2,0,0,1)] data-hidden:scale-25 data-hidden:opacity-0 data-hidden:blur-xs motion-reduce:scale-100! motion-reduce:blur-none!"
      data-hidden={isShown ? undefined : ""}
    >
      <path d={path} />
    </svg>
  );
}
