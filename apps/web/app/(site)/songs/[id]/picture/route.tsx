import { songPicture } from "@/components/songs/song-picture";
import { songById } from "@/lib/songs/songs";
import { songsAreOn } from "@/lib/songs/settings";

/** The picture that a shared link to a song shows. */
export async function GET(_: Request, { params }: RouteContext<"/songs/[id]/picture">) {
  const song = songsAreOn() ? await songById((await params).id) : null;
  return song ? songPicture(song) : new Response(null, { status: 404 });
}
