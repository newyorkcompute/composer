import { songsAreOn } from "@/lib/songs/settings";
import { audioLink, songById } from "@/lib/songs/songs";

/** Sends the player on to the file, as long as the song is on the site. */
export async function GET(_: Request, { params }: RouteContext<"/api/songs/[id]/audio">) {
  const { id } = await params;
  const song = songsAreOn() ? await songById(id) : null;
  if (!song) return new Response("Not found", { status: 404 });
  return new Response(null, {
    status: 302,
    headers: { Location: await audioLink(song.id), "Cache-Control": "private, no-store" },
  });
}
