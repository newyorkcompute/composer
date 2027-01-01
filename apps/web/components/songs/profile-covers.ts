import type { StaticImageData } from "next/image";

import type { ProfileCover } from "@/lib/songs/profile-settings";

import city from "./profile-covers/city.png";
import harbor from "./profile-covers/harbor.png";
import palm from "./profile-covers/palm.png";
import road from "./profile-covers/road.png";

/** Dotted versions of our own pictures, for the top of a page without a picture of its own. */
export const PROFILE_COVER_PICTURES: Record<ProfileCover, { picture: StaticImageData; name: string }> = {
  city: { picture: city, name: "City at night" },
  road: { picture: road, name: "Road at dusk" },
  palm: { picture: palm, name: "Palm shadow" },
  harbor: { picture: harbor, name: "Harbor at night" },
};
