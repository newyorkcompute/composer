import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cache, Suspense, type CSSProperties } from "react";
import googleLogo from "@composer/ui/company-logos/google.svg";
import { CompanyLogo } from "@composer/ui/components/company-logo";
import { Avatar } from "@composer/ui/components/avatar";
import { Skeleton } from "@composer/ui/components/skeleton";
import type { MusicCompany } from "@composer/cloud/songs-contract";

import { Comments } from "@/components/songs/Comments";
import { COVER_PICTURES } from "@/components/songs/covers";
import { DeleteSongButton } from "@/components/songs/DeleteSongButton";
import { LikeButton } from "@/components/songs/LikeButton";
import { ReportSong } from "@/components/songs/ReportDialog";
import { ShareButton } from "@/components/songs/ShareButton";
import { dayOf, songTime } from "@/components/songs/song-time";
import { SongPlayback } from "@/components/songs/SongPlayback";
import { FollowButton } from "@/components/songs/FollowButton";
import { PlayButton, SongWave } from "@/components/songs/SongPlayer";
import { currentAccount } from "@/lib/account";
import { commentsOn } from "@/lib/songs/comments";
import { profileOf, type Person } from "@/lib/songs/profiles";
import { songsAreOn } from "@/lib/songs/settings";
import { followCounts, isFollowing } from "@/lib/songs/follows";
import { likes, moreByArtist, songById, type Song, type SongSummary } from "@/lib/songs/songs";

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
  const { id, title, description, is_listed, profiles: artist } = await openSong((await params).id);
  const images = { url: `/songs/${id}/picture`, width: 1200, height: 630, alt: `${title} by ${artist.name}` };
  const text = description || `A song by ${artist.name}, made in Composer.`;
  return {
    title: `${title} by ${artist.name}`,
    description: text,
    // Someone who picked "only people with the link" doesn't want it in a search.
    robots: is_listed ? undefined : { index: false },
    openGraph: { type: "music.song", title: `${title} by ${artist.name}`, description: text, images },
    twitter: { card: "summary_large_image", images },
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
  const [comments, isLiked, profile, more, { followers }, isFollowed] = await Promise.all([
    commentsOn(song, account?.id),
    account ? likes(account.id, song.id) : false,
    account ? profileOf(account.id) : null,
    moreByArtist(song),
    followCounts(song.account_id),
    account && account.id !== song.account_id ? isFollowing(account.id, song.account_id) : false,
  ]);
  const artist = song.profiles;
  const isOwner = account?.id === song.account_id;
  const marks = comments.map(({ id, author, text, seconds }) => ({ id, name: author.name, text, seconds }));

  return (
    <SongPlayback songId={song.id}>
      <div className="flex flex-col gap-10">
        <header
          className="song-stage grid items-center gap-x-10 gap-y-6 p-4.5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_19.5rem]"
          style={{ "--cover-color": `var(--color-cover-${song.cover})` } as CSSProperties}
        >
          <Image
            src={COVER_PICTURES[song.cover]}
            alt=""
            preload
            sizes="(min-width: 1024px) 312px, 240px"
            className="aspect-square w-60 max-w-full rounded-xl object-cover lg:order-last lg:w-full"
          />
          <div className="flex min-w-0 flex-col gap-8 lg:self-stretch">
            <div className="flex items-center gap-4.5">
              <PlayButton title={song.title} />
              <div className="min-w-0">
                <h1 className="page-title wrap-break-word">{song.title}</h1>
                <Link
                  href={`/people/${artist.handle}`}
                  className="-mb-2 inline-flex min-h-9 items-center text-lg wrap-break-word underline-offset-4 hover:underline"
                >
                  {artist.name}
                </Link>
              </div>
            </div>
            <div className="mt-auto">
              <SongWave title={song.title} seconds={song.seconds} loudness={song.loudness} marks={marks} />
            </div>
          </div>
        </header>

        <div className="grid gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1fr)_19.5rem]">
          <div className="flex min-w-0 flex-col gap-9">
            <div className="flex flex-wrap items-center gap-2">
              <LikeButton songId={song.id} isLiked={isLiked} count={song.song_likes} />
              <ShareButton />
              {isOwner && <DeleteSongButton songId={song.id} />}
              <time dateTime={song.published_at} className="ms-auto text-sm text-muted-foreground">
                {dayOf(song.published_at)}
              </time>
            </div>
            {!song.is_listed && (
              <p className="text-sm text-muted-foreground">Only people with the link can find this song.</p>
            )}
            <SongNotes song={song} />
            <Comments song={song} comments={comments} viewer={account && { id: account.id, hasProfile: profile !== null }} />
          </div>
          <div className="flex min-w-0 flex-col gap-9">
            <Artist person={artist} followers={followers} isFollowed={isFollowed} isOwner={isOwner} />
            {more.length > 0 && (
              <section className="flex flex-col gap-3">
                <h2 className="text-xl font-medium wrap-break-word">More by {artist.name}</h2>
                <ul className="flex flex-col">
                  {more.map((other) => (
                    <OtherSong key={other.id} song={other} />
                  ))}
                </ul>
              </section>
            )}
            {song.lyrics && (
              <section className="flex flex-col gap-3">
                <h2 className="text-xl font-medium">Lyrics</h2>
                <p className="leading-7 wrap-break-word whitespace-pre-line text-muted-foreground">{song.lyrics}</p>
              </section>
            )}
            {!isOwner && (
              <div className="-ms-4">
                <ReportSong songId={song.id} />
              </div>
            )}
          </div>
        </div>
      </div>
    </SongPlayback>
  );
}

function OtherSong({ song }: { song: SongSummary }) {
  return (
    <li>
      <Link href={`/songs/${song.id}`} className="group flex items-center gap-3 py-2">
        <Image
          src={COVER_PICTURES[song.cover]}
          alt=""
          sizes="56px"
          className="size-14 shrink-0 rounded-lg border object-cover"
        />
        <span className="min-w-0">
          <span className="block font-medium wrap-break-word underline-offset-4 group-hover:underline">{song.title}</span>
          <span className="text-sm text-muted-foreground tabular-nums">
            {[song.genre, songTime(song.seconds)].filter(Boolean).join(", ")}
          </span>
        </span>
      </Link>
    </li>
  );
}

function SongSkeleton() {
  return (
    <div role="status" aria-label="Loading the song" className="flex min-h-svh flex-col gap-10">
      <Skeleton className="h-96 w-full rounded-2xl" />
      <Skeleton className="h-11 w-48" />
    </div>
  );
}

/** What the artist wrote about the song, its genre, and the AI behind it. */
function SongNotes({ song }: { song: Pick<Song, "description" | "genre" | "ai_companies"> }) {
  if (!song.description && !song.genre && song.ai_companies.length === 0) return null;
  return (
    <div className="flex flex-col gap-3">
      {song.description && (
        <p className="max-w-[60ch] text-pretty wrap-break-word whitespace-pre-line">{song.description}</p>
      )}
      {song.genre && <p className="self-start rounded-full bg-muted px-3 py-1 text-sm">{song.genre}</p>}
      {song.ai_companies.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          Made with AI
          {song.ai_companies.map((company) => (
            <span key={company} className="flex items-center gap-1.5">
              <CompanyLogo company={company} googleLogo={googleLogo.src} className="size-3.5 shrink-0" />
              {COMPANY_NAMES[company]}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

function Artist({
  person,
  followers,
  isFollowed,
  isOwner,
}: {
  person: Person;
  followers: number;
  isFollowed: boolean;
  isOwner: boolean;
}) {
  return (
    <section aria-label="Artist" className="flex items-center gap-3.5">
      <Avatar name={person.name} picture={person.picture} className="size-14 text-xl" />
      <div className="min-w-0 flex-1 leading-snug">
        <Link
          href={`/people/${person.handle}`}
          className="text-lg font-medium wrap-break-word underline-offset-4 hover:underline"
        >
          {person.name}
        </Link>
        <p className="text-sm text-muted-foreground tabular-nums">
          {followers} {followers === 1 ? "follower" : "followers"}
        </p>
      </div>
      {!isOwner && <FollowButton person={person} isFollowed={isFollowed} />}
    </section>
  );
}
