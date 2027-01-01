import "server-only";

import { supabaseSettings } from "../supabase/settings";

/** Until `SONGS` is `on`, no page or route about songs exists. */
export const songsAreOn = () => process.env.SONGS === "on" && supabaseSettings() !== null;

/** `SONG_PUBLISHERS` has the ids of the accounts that can publish, or `everyone`. Without it, nobody can. */
export function canPublishSongs(accountId: string): boolean {
  const publishers = process.env.SONG_PUBLISHERS ?? "";
  return songsAreOn() && (publishers === "everyone" || publishers.split(",").includes(accountId));
}
