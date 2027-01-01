import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cache, Suspense } from "react";
import googleLogo from "@composer/ui/company-logos/google.svg";
import { Avatar } from "@composer/ui/components/avatar";
import { CompanyLogo } from "@composer/ui/components/company-logo";
import { Skeleton } from "@composer/ui/components/skeleton";
import type { MusicCompany } from "@composer/cloud/songs-contract";

import { Comments } from "@/components/songs/Comments";
import { COVER_PICTURES } from "@/components/songs/covers";
import { DeleteSongButton } from "@/components/songs/DeleteSongButton";
import { LikeButton } from "@/components/songs/LikeButton";
import { ReportDialog } from "@/components/songs/ReportDialog";
import { ShareButton } from "@/components/songs/ShareButton";
import { SongPlayback } from "@/components/songs/SongPlayback";
import { SongPlayer } from "@/components/songs/SongPlayer";
import { currentAccount } from "@/lib/account";
import { commentsOn } from "@/lib/songs/comments";
import { profileOf } from "@/lib/songs/profiles";
import { songsAreOn } from "@/lib/songs/settings";
import { likes, songById } from "@/lib/songs/songs";

const COMPANY_NAMES: Record<MusicCompany, string> = {
  google: "Google Lyria",
  elevenlabs: "ElevenLabs",
  acemusic: "ACE Music",
  mureka: "Mureka",
};

/** The page and its title both need it. */
const openSong = cache(async (id: string) => {
  await connection();
  return (songsAreOn() ? await songById(id) : null) ?? notFound();
});

export async function generateMetadata({ params }: PageProps<"/songs/[id]">): Promise<Metadata> {
  const { title, description, cover, is_listed, profiles: artist } = await openSong((await params).id);
  const { src, width, height } = COVER_PICTURES[cover];
  const text = description || `A song by ${artist.name}, made in Composer.`;
  return {
    title: `${title} by ${artist.name}`,
    description: text,
    // Someone who picked "only people with the link" doesn't want it in a search.
    robots: is_listed ? undefined : { index: false },
    openGraph: { type: "music.song", title: `${title} by ${artist.name}`, description: text, images: { url: src, width, height, alt: "" } },
    twitter: { card: "summary" },
  };
}

export default function SongPage({ params }: PageProps<"/songs/[id]">) {
  return (
    <main id="content" className="site-width pt-[clamp(28px,4vw,56px)]">
      <Suspense fallback={<SongSkeleton />}>
        <SongDetails params={params} />
      </Suspense>
    </main>
  );
}

async function SongDetails({ params }: Pick<PageProps<"/songs/[id]">, "params">) {
  const { id } = await params;
  const [song, account] = await Promise.all([openSong(id), currentAccount()]);
  const [comments, isLiked, profile] = await Promise.all([
    commentsOn(song, account?.id),
    account ? likes(account.id, song.id) : false,
    account ? profileOf(account.id) : null,
  ]);
  const artist = song.profiles;
  const isOwner = account?.id === song.account_id;
  const marks = comments.map(({ id, author, seconds }) => ({ id, name: author.name, seconds }));

  return (
    <SongPlayback songId={song.id}>
      <div className="flex flex-col gap-10">
        <header className="flex flex-col gap-6 sm:flex-row sm:items-end sm:gap-9">
          <Image
            src={COVER_PICTURES[song.cover]}
            alt=""
            preload
            sizes="(min-width: 640px) 280px, 65vw"
            className="aspect-square w-[min(65vw,280px)] shrink-0 rounded-xl border object-cover"
          />
          <div className="flex min-w-0 flex-col gap-4">
            <h1 className="page-title wrap-break-word">{song.title}</h1>
            <Link
              href={`/people/${artist.handle}`}
              className="flex min-h-11 items-center gap-2.5 self-start font-medium underline-offset-4 hover:underline"
            >
              <Avatar name={artist.name} />
              {artist.name}
            </Link>
            {song.description && (
              <p className="max-w-[56ch] text-pretty whitespace-pre-line text-muted-foreground">{song.description}</p>
            )}
            <div className="flex flex-wrap gap-2">
              <LikeButton songId={song.id} isLiked={isLiked} count={song.song_likes} />
              <ShareButton />
              {isOwner && <DeleteSongButton songId={song.id} />}
            </div>
            {!song.is_listed && <p className="text-sm text-muted-foreground">Only people with the link can find this song.</p>}
          </div>
        </header>

        <SongPlayer title={song.title} seconds={song.seconds} loudness={song.loudness} marks={marks} />

        <div className="grid gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Comments song={song} comments={comments} viewer={account && { id: account.id, hasProfile: profile !== null }} />
          <div className="flex flex-col gap-10">
            {song.lyrics && (
              <section className="flex flex-col gap-3">
                <h2 className="text-xl font-medium">Lyrics</h2>
                <p className="leading-7 wrap-break-word whitespace-pre-line">{song.lyrics}</p>
              </section>
            )}
            <section className="flex flex-col items-start gap-3">
              <h2 className="text-xl font-medium">About</h2>
              {song.ai_companies.length > 0 && (
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  Made with AI
                  {song.ai_companies.map((company) => (
                    <span key={company} className="flex items-center gap-1.5 text-muted-foreground">
                      <CompanyLogo company={company} googleLogo={googleLogo.src} className="size-3.5 shrink-0" />
                      {COMPANY_NAMES[company]}
                    </span>
                  ))}
                </p>
              )}
              {!isOwner && (
                <div className="-ms-4">
                  <ReportDialog songId={song.id} />
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </SongPlayback>
  );
}

function SongSkeleton() {
  return (
    <div role="status" aria-label="Loading the song" className="flex min-h-svh flex-col gap-10">
      <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:gap-9">
        <Skeleton className="aspect-square w-[min(65vw,280px)] rounded-xl" />
        <div className="flex flex-col gap-4">
          <Skeleton className="h-11 w-64 max-w-full" />
          <Skeleton className="h-8 w-40" />
        </div>
      </div>
      <Skeleton className="h-16 w-full" />
    </div>
  );
}
