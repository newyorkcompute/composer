import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Skeleton } from "@composer/ui/components/skeleton";

import { Loading, Page } from "@/components/Page";
import { SongList } from "@/components/songs/SongList";
import { SongListSkeleton } from "@/components/songs/SongListSkeleton";
import { currentAccount } from "@/lib/account";
import { signInPath } from "@/lib/next-path";
import { songsAreOn } from "@/lib/songs/settings";
import { songsFromFollowed } from "@/lib/songs/songs";

export const metadata: Metadata = {
  title: "Following",
  description: "The newest songs from people you follow.",
  robots: { index: false },
};

export default function FollowingPage() {
  return (
    <Page className="site-width pt-[clamp(28px,4vw,56px)]">
      <div className="max-w-195">
        <h1 className="page-title">Following</h1>
        <Loading
          shapes={
            <div role="status" aria-label="Loading songs">
              <Skeleton className="mt-3.5 mb-9.5 h-4 w-72 max-w-full" />
              <SongListSkeleton showsArtists />
            </div>
          }
        >
          <NewSongs />
        </Loading>
      </div>
    </Page>
  );
}

async function NewSongs() {
  await connection();
  if (!songsAreOn()) notFound();
  const account = (await currentAccount()) ?? redirect(signInPath("/following"));
  const songs = await songsFromFollowed(account.id);
  if (songs.length === 0) {
    return <p className="mt-2 text-muted-foreground">Follow someone on their page, and their new songs show up here.</p>;
  }
  return (
    <>
      <p className="mt-2 mb-8 text-muted-foreground">The newest songs from people you follow.</p>
      <SongList songs={songs} showsArtists />
    </>
  );
}
