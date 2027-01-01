/* eslint-disable @next/next/no-img-element, no-restricted-syntax -- a drawing, which knows neither next/image nor the style sheet */
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { SongCover } from "@composer/cloud/song-covers";
import { LOGO_SLICE_PATHS } from "@composer/ui/logo-motion";
import { ImageResponse } from "next/og";

import type { Song } from "@/lib/songs/songs";

import { inlineOwnPicture, inlinePicture } from "./inline-picture";
import { songTime } from "./song-time";
import { titleSize } from "./title-size";

const SONG_PICTURE_SIZE = { width: 1200, height: 630 };
const MARGIN = 52;
const TEXT_WIDTH = SONG_PICTURE_SIZE.width - SONG_PICTURE_SIZE.height - 2 * MARGIN;
const TITLE_HEIGHT = 380;
const CACHE = "public, max-age=300, s-maxage=3600";

/** --color-cover-* in theme.css, which a drawing can't read. */
export const COVER_COLORS: Record<SongCover, string> = {
  "easy-now": "#7d3f17",
  "last-light-on": "#2b4e7a",
  "long-way-home": "#6e425b",
  "only-loud": "#36576a",
  "rain-check": "#3b5440",
  "stay-till-six": "#882422",
};

const font = (file: string) => readFile(join(process.cwd(), "components/songs/link-picture-fonts", file));

/** Their own picture, or one of ours when there is none or it can't be reached, each on its color. */
async function coverOf({ cover, cover_picture, cover_color }: Pick<Song, "cover" | "cover_picture" | "cover_color">) {
  const own = await inlineOwnPicture(cover_picture);
  if (own) return { picture: own, color: cover_color ?? COVER_COLORS[cover] };
  const file = await readFile(join(process.cwd(), "../../packages/ui/src/song-covers", `${cover}.jpg`));
  return { picture: inlinePicture("image/jpeg", file), color: COVER_COLORS[cover] };
}

/** A song's title on the color of its cover, with the cover beside it. */
export async function songPicture({
  title,
  genre,
  seconds,
  profiles: artist,
  ...covers
}: Pick<Song, "title" | "cover" | "cover_picture" | "cover_color" | "genre" | "seconds" | "profiles">) {
  const [{ picture, color }, regular, semiBold, mono] = await Promise.all([
    coverOf(covers),
    font("Geist-Regular.ttf"),
    font("Geist-SemiBold.ttf"),
    font("GeistMono-Medium.ttf"),
  ]);
  const size = titleSize(title, TEXT_WIDTH);
  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", background: color, color: "white", fontFamily: "Geist" }}>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "space-between", padding: MARGIN }}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div
              style={{
                display: "block",
                fontSize: size,
                fontWeight: 600,
                lineHeight: 1,
                letterSpacing: "-0.045em",
                wordBreak: "break-word",
                lineClamp: Math.floor(TITLE_HEIGHT / size),
              }}
            >
              {title}
            </div>
            <div style={{ display: "block", marginTop: 20, fontSize: 38, lineClamp: 1 }}>{artist.name}</div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 28, fontFamily: "Geist Mono", fontSize: 23 }}>
            <div style={{ display: "flex", flexShrink: 0, alignItems: "center", gap: 12, fontFamily: "Geist", fontWeight: 600, fontSize: 28 }}>
              <svg viewBox="9 9 82 82" width={32} height={32}>
                {LOGO_SLICE_PATHS.map((path) => (
                  <path key={path} fill="currentColor" d={path} />
                ))}
              </svg>
              Composer
            </div>
            {genre ? <div style={{ display: "block", minWidth: 0, lineClamp: 1, wordBreak: "break-all" }}>{genre}</div> : null}
            <div style={{ flexShrink: 0 }}>{songTime(seconds)}</div>
          </div>
        </div>
        <img src={picture} alt="" width={SONG_PICTURE_SIZE.height} height={SONG_PICTURE_SIZE.height} />
      </div>
    ),
    {
      ...SONG_PICTURE_SIZE,
      headers: { "cache-control": CACHE },
      fonts: [
        { name: "Geist", data: regular, weight: 400 },
        { name: "Geist", data: semiBold, weight: 600 },
        { name: "Geist Mono", data: mono, weight: 400 },
      ],
    },
  );
}
