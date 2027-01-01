import Image from "next/image";
import { cn } from "@composer/ui/lib/utils";

import type { ProfileCover as CoverName } from "@/lib/songs/profile-settings";

import { PROFILE_COVER_PICTURES } from "./profile-covers";

/** The wide picture at the top of someone's page: their own, or one of ours. */
export function ProfileCover({
  cover,
  ownPicture,
  sizes,
  preload,
  className,
}: {
  cover: CoverName;
  ownPicture: string | null;
  sizes: string;
  preload?: boolean;
  className?: string;
}) {
  // The largest thing on the page: first in line, and painted together with the text.
  const first = preload ? ({ fetchPriority: "high", decoding: "sync" } as const) : undefined;
  const look = cn("w-full border bg-muted object-cover", className);
  // eslint-disable-next-line @next/next/no-img-element -- already small, and our server needn't fetch it for every size
  if (ownPicture) return <img src={ownPicture} alt="" {...first} className={look} />;
  return <Image src={PROFILE_COVER_PICTURES[cover].picture} alt="" sizes={sizes} preload={preload} {...first} className={look} />;
}
