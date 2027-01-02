"use client";

import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import type { ListedSong } from "@/lib/songs/songs";

import { PlayerBar } from "./PlayerBar";
import type { WaveformPlayback } from "./Waveform";

/** What the player needs to play a song and to show it on every page. */
export interface PlayerSong
  extends Pick<ListedSong, "id" | "title" | "cover" | "cover_picture" | "seconds" | "loudness"> {
  artist: { name: string };
  /** The address of the sound, if it isn't the one of a published song. */
  url?: string;
  /** False on a site without a database, where songs have no pages. */
  hasPage?: boolean;
}

export interface Player {
  current?: PlayerSong;
  playback: WaveformPlayback;
  /** Starts a song, or goes on with it where it stopped. The ones in `queue` come after it. */
  play(song: PlayerSong, options?: { from?: number; queue?: PlayerSong[] }): void;
  pause(): void;
  /** Goes to a moment of a song. If something was playing, it plays from there. */
  moveTo(song: PlayerSong, seconds: number): void;
  /** Plays the next song in the queue, if there is one. */
  playNext?: () => void;
  /** Shows songs as they are now, such as with a new cover. */
  refresh(songs: PlayerSong[]): void;
  /** Stops a song that is about to be deleted. */
  remove(songId: string): void;
}

const PlayerContext = createContext<Player | null>(null);

export function usePlayer(): Player {
  const player = use(PlayerContext);
  if (!player) throw new Error("usePlayer needs a PlayerProvider around it");
  return player;
}

/** Keeps the player's songs the same as on the page. */
export function useRefreshedSongs(songs: PlayerSong[]) {
  const { refresh } = usePlayer();
  useEffect(() => refresh(songs), [refresh, songs]);
}

/** The one player of the whole site. It is around every page, so that a song goes on when people open another one. */
export function PlayerProvider({ children }: { children: ReactNode }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [queue, setQueue] = useState<PlayerSong[]>([]);
  const [currentId, setCurrentId] = useState<string>();
  const [isPlaying, setIsPlaying] = useState(false);
  const [second, setSecond] = useState(0);

  const refresh = useCallback((songs: PlayerSong[]) => {
    const fresh = new Map(songs.map((song) => [song.id, song]));
    setQueue((old) => (old.some(({ id }) => fresh.has(id)) ? old.map((song) => fresh.get(song.id) ?? song) : old));
  }, []);

  const player = useMemo<Player>(() => {
    const currentIndex = queue.findIndex(({ id }) => id === currentId);
    const next = currentIndex >= 0 ? queue[currentIndex + 1] : undefined;

    function load(audio: HTMLAudioElement, song: PlayerSong, from: number) {
      audio.src = song.url ?? `/api/songs/${song.id}/audio`;
      audio.currentTime = from;
      setCurrentId(song.id);
      setSecond(Math.floor(from));
      if (!queue.some(({ id }) => id === song.id)) setQueue([song]);
    }

    function start(audio: HTMLAudioElement) {
      // It fails when the song can't load, or when another one is picked before it starts.
      audio.play().catch(() => setIsPlaying(!audio.paused && !audio.error));
    }

    const play: Player["play"] = (song, { from, queue: newQueue } = {}) => {
      const audio = audioRef.current;
      if (!audio) return;
      if (song.id !== currentId) load(audio, song, from ?? 0);
      // The address of the file runs out. Loading again gets a new one.
      else if (audio.error) load(audio, song, from ?? audio.currentTime);
      else if (from !== undefined) {
        audio.currentTime = from;
        setSecond(Math.floor(from));
      }
      if (newQueue) setQueue(newQueue);
      start(audio);
    };

    return {
      current: queue[currentIndex],
      playback: { audioRef, isPlaying, second },
      play,
      pause: () => audioRef.current?.pause(),
      moveTo(song, seconds) {
        const audio = audioRef.current;
        if (!audio) return;
        if (!audio.paused) return play(song, { from: seconds });
        if (song.id !== currentId) return load(audio, song, seconds);
        audio.currentTime = seconds;
        setSecond(Math.floor(seconds));
      },
      playNext: next && (() => play(next)),
      refresh,
      remove(songId) {
        if (songId === currentId) {
          audioRef.current?.pause();
          setCurrentId(undefined);
        }
        setQueue((old) => old.filter(({ id }) => id !== songId));
      },
    };
  }, [queue, currentId, isPlaying, second, refresh]);

  return (
    <PlayerContext value={player}>
      {children}
      {/* react-doctor-disable-next-line react-doctor/media-has-caption -- the words are on the song's page */}
      <audio
        ref={audioRef}
        preload="none"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onError={() => setIsPlaying(false)}
        onEnded={(event) => {
          if (player.playNext) return player.playNext();
          event.currentTarget.currentTime = 0;
          setSecond(0);
        }}
        onTimeUpdate={(event) => setSecond(Math.floor(event.currentTarget.currentTime))}
      />
      {player.current && <PlayerBar song={player.current} player={player} />}
    </PlayerContext>
  );
}
