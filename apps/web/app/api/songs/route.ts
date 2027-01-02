import { publishSongSchema } from "@composer/cloud/songs-contract";

import { accountOfRequest } from "@/lib/account";
import { limitedJson } from "@/lib/limited-body";
import { PictureProblem } from "@/lib/songs/pictures";
import { ensureProfile } from "@/lib/songs/profiles";
import { refuse, refuseCover } from "@/lib/songs/refuse";
import { canPublishSongs, songsAreOn } from "@/lib/songs/settings";
import { startSong } from "@/lib/songs/songs";

/** Room for the largest cover that `publishSongSchema` takes, and the texts. */
const MAX_BODY_BYTES = 2_500_000;

/** The app starts to publish a song. It then sends the file to the address in the answer. */
export async function POST(request: Request) {
  if (!songsAreOn()) return refuse("songs_off");
  const account = await accountOfRequest(request);
  if (!account) return refuse("signed_out");
  if (!canPublishSongs(account.id)) return refuse("not_open");
  const song = publishSongSchema.safeParse(await limitedJson(request, MAX_BODY_BYTES));
  if (!song.success) return refuse("bad_song");
  // Their terms allow no library of songs without a written agreement, and we have none.
  if (song.data.aiCompanies.includes("elevenlabs")) return refuse("elevenlabs");
  await ensureProfile(account.id, song.data.artistName);
  try {
    const upload = await startSong(account.id, song.data);
    return upload ? Response.json(upload, { status: 201 }) : refuse("too_many_songs");
  } catch (error) {
    if (error instanceof PictureProblem) return refuseCover(error);
    throw error;
  }
}
