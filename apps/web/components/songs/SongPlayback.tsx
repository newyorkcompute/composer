"use client";

import { createContext, use, useMemo, type ReactNode } from "react";

import { usePlayer, useRefreshedSongs, type PlayerSong } from "./Player";
import type { WaveformPlayback } from "./Waveform";

interface SongPlayback {
  song: PlayerSong;
  /** Left out while the player has another song. */
  playback?: WaveformPlayback;
  toggle(): void;
  moveTo(seconds: number): void;
}

const SongContext = createContext<PlayerSong | null>(null);

/** The site's player, as far as it is about the song of this page. */
export function useSongPlayback(): SongPlayback {
  const song = use(SongContext);
  if (!song) throw new Error("useSongPlayback needs a SongPlayback around it");
  const player = usePlayer();
  const playback = player.current?.id === song.id ? player.playback : undefined;
  return {
    song,
    playback,
    toggle: () => (playback?.isPlaying ? player.pause() : player.play(song)),
    moveTo: (seconds) => player.moveTo(song, seconds),
  };
}

/** Says which song a page is about, for the wave, the times in the comments, and the box to write one. */
export function SongPlayback({ song, children }: { song: PlayerSong; children: ReactNode }) {
  useRefreshedSongs(useMemo(() => [song], [song]));
  return <SongContext value={song}>{children}</SongContext>;
}
