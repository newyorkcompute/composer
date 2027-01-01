import type { SongCover } from "@composer/cloud/songs-contract";
import type { StaticImageData } from "next/image";

import easyNow from "../demo-songs/easy-now.jpg";
import lastLightOn from "../demo-songs/last-light-on.jpg";
import longWayHome from "../demo-songs/long-way-home.jpg";
import onlyLoud from "../demo-songs/only-loud.jpg";
import rainCheck from "../demo-songs/rain-check.jpg";
import stayTillSix from "../demo-songs/stay-till-six.jpg";

export const COVER_PICTURES: Record<SongCover, StaticImageData> = {
  "easy-now": easyNow,
  "last-light-on": lastLightOn,
  "long-way-home": longWayHome,
  "only-loud": onlyLoud,
  "rain-check": rainCheck,
  "stay-till-six": stayTillSix,
};
