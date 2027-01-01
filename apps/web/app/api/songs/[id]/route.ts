import { revalidateTag } from "next/cache";
import type { PublishedSong } from "@composer/cloud/songs-contract";

import { accountOfRequest } from "@/lib/account";
import { accountTag, NOT_FOUND_TAG } from "@/lib/songs/account-tag";
import { refuse } from "@/lib/songs/refuse";
import { canPublishSongs, songsAreOn } from "@/lib/songs/settings";
import { finishSong } from "@/lib/songs/songs";

/** The app has sent the file, so the song goes on the site. */
export async function POST(request: Request, { params }: RouteContext<"/api/songs/[id]">) {
  if (!songsAreOn()) return refuse("songs_off");
  const account = await accountOfRequest(request);
  if (!account) return refuse("signed_out");
  if (!canPublishSongs(account.id)) return refuse("not_open");
  const { id } = await params;
  if (!(await finishSong(account.id, id))) return refuse("no_file");
  for (const tag of [accountTag(account.id), NOT_FOUND_TAG]) revalidateTag(tag, { expire: 0 });
  return Response.json({ url: new URL(`/songs/${id}`, request.url).href } satisfies PublishedSong);
}
