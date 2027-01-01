"use client";

import { createContext, use, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";

import { usePauseOnLeave } from "./use-pause-on-leave";

interface Playback {
  audioRef: RefObject<HTMLAudioElement | null>;
  isPlaying: boolean;
  /** Whole seconds, for text. `audioRef` has the exact time. */
  second: number;
  toggle(): void;
  moveTo(seconds: number): void;
}

const PlaybackContext = createContext<Playback | null>(null);

export function useSongPlayback(): Playback {
  const playback = use(PlaybackContext);
  if (!playback) throw new Error("useSongPlayback needs a SongPlayback around it");
  return playback;
}

/** Plays one song for the wave, the times in the comments, and the box to write one. */
export function SongPlayback({ songId, children }: { songId: string; children: ReactNode }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [second, setSecond] = useState(0);
  usePauseOnLeave(audioRef);

  const playback = useMemo<Playback>(
    () => ({
      audioRef,
      isPlaying,
      second,
      toggle() {
        const audio = audioRef.current;
        if (!audio) return;
        if (!audio.paused) return audio.pause();
        // The address of the file runs out. Loading again gets a new one.
        if (audio.error) audio.load();
        audio.play().catch(() => setIsPlaying(false));
      },
      moveTo(seconds) {
        if (audioRef.current) audioRef.current.currentTime = seconds;
        setSecond(Math.floor(seconds));
      },
    }),
    [isPlaying, second],
  );

  return (
    <PlaybackContext value={playback}>
      {/* react-doctor-disable-next-line react-doctor/media-has-caption -- the words are under Lyrics */}
      <audio
        ref={audioRef}
        src={`/api/songs/${songId}/audio`}
        preload="none"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onError={() => setIsPlaying(false)}
        onEnded={() => playback.moveTo(0)}
        onTimeUpdate={(event) => setSecond(Math.floor(event.currentTarget.currentTime))}
      />
      {children}
    </PlaybackContext>
  );
}
