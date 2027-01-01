import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cache, Suspense } from "react";
import { Avatar } from "@composer/ui/components/avatar";
import { Skeleton } from "@composer/ui/components/skeleton";

import { COVER_PICTURES } from "@/components/songs/covers";
import { EditProfile } from "@/components/songs/EditProfile";
import { ShareButton } from "@/components/songs/ShareButton";
import { songTime } from "@/components/songs/song-time";
import { StructuredData } from "@/components/StructuredData";
import { currentAccount } from "@/lib/account";
import { SITE_URL } from "@/lib/site";
import { canPublishSongs, songsAreOn } from "@/lib/songs/settings";
import { artistPage, type SongSummary } from "@/lib/songs/songs";

/** The page and its title both need it. */
const openPage = cache(async (handle: string) => {
  await connection();
  if (!songsAreOn()) notFound();
  const viewer = await currentAccount();
  const page = (await artistPage(handle, viewer?.id)) ?? notFound();
  return { ...page, isMine: page.accountId === viewer?.id };
});

export async function generateMetadata({ params }: PageProps<"/people/[handle]">): Promise<Metadata> {
  const { profile } = await openPage((await params).handle);
  return { title: profile.name, description: profile.bio || `Songs by ${profile.name}, made in Composer.` };
}

export default function PersonPage({ params }: PageProps<"/people/[handle]">) {
  return (
    <main id="content" className="site-width pt-[clamp(28px,4vw,56px)]">
      <Suspense fallback={<PersonSkeleton />}>
        <Person params={params} />
      </Suspense>
    </main>
  );
}

async function Person({ params }: Pick<PageProps<"/people/[handle]">, "params">) {
  const { accountId, profile, songs, isMine } = await openPage((await params).handle);
  const likes = songs.reduce((total, song) => total + song.song_likes, 0);
  return (
    <div className="flex flex-col gap-10">
      <StructuredData
        data={{
          "@type": "ProfilePage",
          mainEntity: {
            "@type": "Person",
            name: profile.name,
            alternateName: profile.handle,
            description: profile.bio || undefined,
            url: `${SITE_URL}/people/${profile.handle}`,
          },
        }}
      />
      <header className="flex flex-col gap-6 sm:flex-row sm:items-center">
        <Avatar name={profile.name} className="size-24 text-4xl" />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <h1 className="page-title wrap-break-word">{profile.name}</h1>
          {profile.bio && <p className="max-w-[56ch] text-pretty whitespace-pre-line">{profile.bio}</p>}
          <p className="text-muted-foreground">
            {songs.length} {songs.length === 1 ? "song" : "songs"}, {likes} {likes === 1 ? "like" : "likes"}
          </p>
        </div>
        <div className="flex gap-2">
          {isMine && <EditProfile name={profile.name} bio={profile.bio} />}
          <ShareButton />
        </div>
      </header>
      {songs.length === 0 ? (
        <p className="text-muted-foreground">
          {isMine && canPublishSongs(accountId) ? "No songs yet. In Composer, open Export and choose Publish song." : "No songs yet."}
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 sm:gap-x-5">
          {songs.map((song) => (
            <SongCard key={song.id} song={song} />
          ))}
        </ul>
      )}
    </div>
  );
}

function SongCard({ song }: { song: SongSummary }) {
  return (
    <li>
      <Link href={`/songs/${song.id}`} className="group flex flex-col gap-3">
        <Image
          src={COVER_PICTURES[song.cover]}
          alt=""
          sizes="(min-width: 1176px) 365px, (min-width: 640px) 31vw, 46vw"
          className="aspect-square w-full rounded-xl border object-cover transition-opacity group-hover:opacity-85"
        />
        <span>
          <span className="block font-medium wrap-break-word">{song.title}</span>
          <span className="text-sm text-muted-foreground tabular-nums">{songTime(song.seconds)}</span>
        </span>
      </Link>
    </li>
  );
}

function PersonSkeleton() {
  return (
    <div role="status" aria-label="Loading the profile" className="flex min-h-svh items-start gap-6">
      <Skeleton className="size-24 rounded-full" />
      <Skeleton className="h-11 w-64 max-w-full" />
    </div>
  );
}
