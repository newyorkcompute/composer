/** The pictures that a song on the website can have. */
export const SONG_COVERS = [
  "long-way-home",
  "rain-check",
  "last-light-on",
  "only-loud",
  "easy-now",
  "stay-till-six",
] as const;
export type SongCover = (typeof SONG_COVERS)[number];

/** What each of them shows, for people who pick one. */
export const SONG_COVER_NAMES: Record<SongCover, string> = {
  "long-way-home": "Street lights at dusk",
  "rain-check": "Mug at a rainy window",
  "last-light-on": "Lamp on a pier at night",
  "only-loud": "Van by the sea",
  "easy-now": "Palm shadow on orange",
  "stay-till-six": "Chair on red",
};

/** What someone's own cover is cut and shrunk to, in pixels: over twice its largest size on a page. */
export const COVER_PICTURE_SIZE = { width: 800, height: 800 } as const;
