"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@composer/ui/components/button";

const SONG_URL = new URL("./long-way-home.mp3", import.meta.url).href;
const SONG_SECONDS = 59;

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
    if (isPlaying) audio.pause();
    // It fails when the song can't load, and the button goes back to Play.
    else audio.play().catch(() => setIsPlaying(false));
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
      <Button size="xl" className="min-w-28 ps-4" onClick={togglePlaying}>
        <svg aria-hidden viewBox="0 0 16 16" fill="currentColor">
          <path d={isPlaying ? "M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z" : "M4 2.5v11l9.5-5.5z"} />
        </svg>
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
    </section>
  );
}

function timeText(seconds: number) {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
