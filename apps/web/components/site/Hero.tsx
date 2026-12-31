"use client";

import { SongFilm, useFilmPlayback } from "@composer/ui/song-film";
import type { ReactNode } from "react";
import { SongWave } from "@/components/song-wave/SongWave";
import { SunlightPicture } from "@/components/sunlight/SunlightPicture";

/**
 * The first screen of the home page: its words beside a picture, and the film of the app on a
 * slow wave in the track colors. The film's pause button stops all that moves.
 */
export function Hero({ children }: { children: ReactNode }) {
  const playback = useFilmPlayback();
  const isMoving = playback.isPlaying && !playback.isReduced;
  return (
    <div className="hero">
      <div className="hero-words site-width pt-[clamp(40px,6vw,88px)]">
        <SunlightPicture isMoving={isMoving} />
        {children}
      </div>
      <div className="site-width">
        <div className="film-panel">
          <SongWave isMoving={isMoving} />
          <div className="film-window">
            <SongFilm playback={playback} opensOnSong />
          </div>
        </div>
      </div>
    </div>
  );
}
