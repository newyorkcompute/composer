"use client";

import { useState } from "react";
import { SongFilm } from "@composer/ui/song-film";
import { SongWave } from "@/components/song-wave/SongWave";

/** The film of the app, on a slow wave in the track colors. The film's pause button stops both. */
export function FilmPanel() {
  const [isPlaying, setIsPlaying] = useState(false);
  return (
    <div className="film-panel">
      <SongWave isMoving={isPlaying} />
      <div className="film-window">
        <SongFilm opensOnSong onPlayingChange={setIsPlaying} />
      </div>
    </div>
  );
}
