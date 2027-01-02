import { COVER_PICTURE_SIZE } from "@composer/cloud/song-covers";

/** Our own pictures for the top of a person's page. New pages start with the first. */
export const PROFILE_COVERS = ["city", "road", "palm", "harbor"] as const;
export type ProfileCover = (typeof PROFILE_COVERS)[number];

export const PROFILE_TEXT_LIMITS = { city: 60, bio: 300, link: 200 } as const;
export const MAX_LINKS = 5;

/** What an uploaded picture is cut and shrunk to, in pixels: twice its largest size on the page. */
export const PICTURE_SIZES = {
  picture: { width: 400, height: 400 },
  cover: { width: 2272, height: 528 },
  songCover: COVER_PICTURE_SIZE,
} as const;
export type PictureKind = keyof typeof PICTURE_SIZES;

/** In the address of a new page whose first picture couldn't be used. */
export const PICTURE_MISSING = "picture-missing";

/** Why people can report someone's page. The database has the same list. */
export const PROFILE_REPORT_REASONS = {
  impersonation: "It pretends to be someone else",
  picture: "A picture is sexual, violent or hateful",
  consent: "It shows someone without their consent",
  spam: "It’s spam",
  other: "Something else",
} as const;
