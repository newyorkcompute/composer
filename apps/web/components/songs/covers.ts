import type { SongCover } from "@composer/cloud/songs-contract";
import type { StaticImageData } from "next/image";

import easyNow from "@composer/ui/song-covers/easy-now.jpg";
import lastLightOn from "@composer/ui/song-covers/last-light-on.jpg";
import longWayHome from "@composer/ui/song-covers/long-way-home.jpg";
import onlyLoud from "@composer/ui/song-covers/only-loud.jpg";
import rainCheck from "@composer/ui/song-covers/rain-check.jpg";
import stayTillSix from "@composer/ui/song-covers/stay-till-six.jpg";

export const COVER_PICTURES: Record<SongCover, StaticImageData> = {
  "easy-now": easyNow,
  "last-light-on": lastLightOn,
  "long-way-home": longWayHome,
  "only-loud": onlyLoud,
  "rain-check": rainCheck,
  "stay-till-six": stayTillSix,
};
