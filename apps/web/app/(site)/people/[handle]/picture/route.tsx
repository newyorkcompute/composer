/* eslint-disable @next/next/no-img-element, no-restricted-syntax -- a drawing, which knows neither next/image nor the style sheet */
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { ImageResponse } from "next/og";

import { profileAt } from "@/lib/songs/profiles";
import { songsAreOn } from "@/lib/songs/settings";

const SIZE = { width: 1200, height: 630 };
const COVER_HEIGHT = 400;
const PICTURE_SIZE = 220;
/** The website's dark page and text. */
const PAGE = "#14120b";
const TEXT = "#f7f7f4";
const CACHE = "public, max-age=300, s-maxage=3600";

const inline = (type: string, file: ArrayBuffer | Buffer) =>
  `data:${type};base64,${Buffer.from(file as ArrayBuffer).toString("base64")}`;

/** One of someone's own pictures, which are always JPEG. Without it the preview still has the name. */
async function ownPicture(address: string | null) {
  if (!address) return null;
  try {
    const response = await fetch(address, { signal: AbortSignal.timeout(5_000) });
    return response.ok ? inline("image/jpeg", await response.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

/** The picture that a shared link to someone's page shows. */
export async function GET(_: Request, { params }: RouteContext<"/people/[handle]/picture">) {
  const profile = songsAreOn() ? await profileAt((await params).handle) : null;
  if (!profile) return new Response(null, { status: 404 });
  const [picture, ownCover] = await Promise.all([ownPicture(profile.picture), ownPicture(profile.coverPicture)]);
  const cover =
    ownCover ??
    inline("image/png", await readFile(join(process.cwd(), "components/songs/profile-covers", `${profile.cover}.png`)));
  return new ImageResponse(
    (
      <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", background: PAGE, color: TEXT }}>
        <img src={cover} alt="" width={SIZE.width} height={COVER_HEIGHT} style={{ objectFit: "cover" }} />
        <div style={{ display: "flex", alignItems: "flex-end", gap: 36, padding: "0 56px", marginTop: -PICTURE_SIZE / 2 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
              width: PICTURE_SIZE,
              height: PICTURE_SIZE,
              borderRadius: PICTURE_SIZE,
              border: `10px solid ${PAGE}`,
              background: TEXT,
              color: PAGE,
              fontSize: 96,
              overflow: "hidden",
            }}
          >
            {picture ? (
              <img src={picture} alt="" width={PICTURE_SIZE - 20} height={PICTURE_SIZE - 20} />
            ) : (
              [...profile.name][0].toUpperCase()
            )}
          </div>
          <div style={{ display: "flex", flexDirection: "column", flex: 1, paddingBottom: 4 }}>
            <div style={{ display: "block", fontSize: 64, lineClamp: 1 }}>{profile.name}</div>
            <div style={{ fontSize: 30, opacity: 0.7 }}>{profile.city || "On Composer"}</div>
          </div>
        </div>
      </div>
    ),
    { ...SIZE, headers: { "cache-control": CACHE } },
  );
}
