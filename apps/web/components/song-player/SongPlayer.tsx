"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@composer/ui/components/button";

const SONG_URL = new URL("./long-way-home.mp3", import.meta.url).href;
const SONG_SECONDS = 59;

const LYRICS = [
  "Streetlights hung on an empty avenue",
  "Window down and the night is coming through",
  "Every red light gives me time to think",
  "City in the mirror, fading into pink",
  "So take the long way home with me",
  "Nowhere that we need to be",
  "Turn it up and let it play",
  "We’ll be here till the break of day",
  "Take the long way home",
];

/** One song made with AI, to hear on request. Its sound loads only after the first press. */
export function SongPlayer() {
  const audioRef = useRef<HTMLAudioElement>(null);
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

  function togglePlaying() {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.pause();
      return;
    }
    // After a failed load, only this makes it ask for the song again.
    if (audio.error) audio.load();
    // It fails when the song can't load, and the button goes back to Play.
    audio.play().catch(() => setIsPlaying(false));
  }

  function moveTo(position: number) {
    if (audioRef.current) audioRef.current.currentTime = position;
    setSeconds(position);
  }

  const time = timeText(seconds);
  return (
    <section aria-label="A song made with AI" className="song-player">
      <audio
        ref={audioRef}
        src={SONG_URL}
        preload="none"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => moveTo(0)}
      />
      <Button size="xl" className="min-w-24 ps-3.5" onClick={togglePlaying}>
        <span aria-hidden className="grid">
          <ButtonIcon path="M4 2.5v11l9.5-5.5z" isShown={!isPlaying} />
          <ButtonIcon path="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z" isShown={isPlaying} />
        </span>
        {isPlaying ? "Pause" : "Play"}
      </Button>
      <div>
        <h2 className="font-medium">Long Way Home</h2>
        <p className="text-sm text-muted-foreground">
          Made with ACE Music, an AI model you can use in Composer
        </p>
      </div>
      <div className="song-player-wave">
        <div aria-hidden />
        <div aria-hidden style={{ clipPath: `inset(0 ${100 - (seconds / SONG_SECONDS) * 100}% 0 0)` }} />
        {/* eslint-disable-next-line no-restricted-syntax -- invisible, over the drawn waveform */}
        <input
          type="range"
          aria-label="Position in the song"
          aria-valuetext={`${time} of ${timeText(SONG_SECONDS)}`}
          max={SONG_SECONDS}
          value={Math.floor(seconds)}
          onChange={(event) => moveTo(event.target.valueAsNumber)}
        />
      </div>
      <span aria-hidden className="song-player-time">
        {time}
      </span>
      <details className="col-span-full text-sm text-muted-foreground">
        <summary className="w-fit cursor-pointer py-3 hover:text-foreground">Lyrics</summary>
        <p>A slow R&amp;B song, sung by a woman over electric piano, bass and drums.</p>
        <p className="mt-3 whitespace-pre-line">{LYRICS.join("\n")}</p>
      </details>
    </section>
  );
}

/** Both icons stay in one place, so that they fade into each other. */
function ButtonIcon({ path, isShown }: { path: string; isShown: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="currentColor"
      className="[grid-area:1/1] transition-[opacity,filter,scale] duration-300 ease-[cubic-bezier(0.2,0,0,1)] data-hidden:scale-25 data-hidden:opacity-0 data-hidden:blur-xs motion-reduce:scale-100! motion-reduce:blur-none!"
      data-hidden={isShown ? undefined : ""}
    >
      <path d={path} />
    </svg>
  );
}

function timeText(seconds: number) {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
