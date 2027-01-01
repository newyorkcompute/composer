import Image from "next/image";

import type { SongSummary } from "@/lib/songs/songs";

import { COVER_PICTURES } from "./covers";

/** A song's cover: their own picture, or one of ours. */
export function CoverPicture({
  song,
  sizes,
  preload = false,
  className,
}: {
  song: Pick<SongSummary, "cover" | "cover_picture">;
  sizes: string;
  /** For the largest thing on the page: first in line, and painted together with the text. */
  preload?: boolean;
  className?: string;
}) {
  const first = preload ? ({ fetchPriority: "high", decoding: "sync" } as const) : undefined;
  if (song.cover_picture) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- already small, and our server needn't fetch it for every size
      <img src={song.cover_picture} alt="" loading={preload ? undefined : "lazy"} {...first} className={className} />
    );
  }
  return <Image src={COVER_PICTURES[song.cover]} alt="" sizes={sizes} preload={preload} {...first} className={className} />;
}
