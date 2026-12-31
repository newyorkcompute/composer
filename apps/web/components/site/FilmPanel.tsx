"use client";

import { SongFilm, useFilmPlayback } from "@composer/ui/song-film";
import { SongWave } from "@/components/song-wave/SongWave";

/** The film of the app, on a slow wave in the track colors. The film's pause button stops both. */
export function FilmPanel() {
  const playback = useFilmPlayback();
  return (
    <div className="film-panel">
      <SongWave isMoving={playback.isPlaying && !playback.isReduced} />
      <div className="film-window">
        <SongFilm playback={playback} opensOnSong />
      </div>
    </div>
  );
}
