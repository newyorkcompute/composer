import { CheckIcon, LinkIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cache, Suspense } from "react";
import { Avatar } from "@composer/ui/components/avatar";
import { Skeleton } from "@composer/ui/components/skeleton";

import { EditProfile } from "@/components/songs/EditProfile";
import { FollowButton } from "@/components/songs/FollowButton";
import { PeopleDialog } from "@/components/songs/PeopleDialog";
import { ProfileCover } from "@/components/songs/ProfileCover";
import { ReportProfile } from "@/components/songs/ReportDialog";
import { ShareProfile } from "@/components/songs/ShareProfile";
import { SongList } from "@/components/songs/SongList";
import { StructuredData } from "@/components/StructuredData";
import { currentAccount } from "@/lib/account";
import { SITE_URL } from "@/lib/site";
import { followCounts, isFollowing, type FollowCounts } from "@/lib/songs/follows";
import { shortAddress } from "@/lib/songs/links";
import { profileAt, type Profile } from "@/lib/songs/profiles";
import { canPublishSongs, songsAreOn } from "@/lib/songs/settings";
import { songsOf } from "@/lib/songs/songs";

/** The page and its title both need it. */
const openProfile = cache(async (handle: string): Promise<Profile> => {
  await connection();
  if (!songsAreOn()) notFound();
  return (await profileAt(handle)) ?? notFound();
});

export async function generateMetadata({ params }: PageProps<"/people/[handle]">): Promise<Metadata> {
  const { handle, name, bio } = await openProfile((await params).handle);
  const images = [{ url: `/people/${handle}/picture`, width: 1200, height: 630 }];
  return {
    title: name,
    description: bio || `Songs by ${name}, made in Composer.`,
    openGraph: { type: "profile", images },
    twitter: { card: "summary_large_image", images },
  };
}

export default function PersonPage({ params }: PageProps<"/people/[handle]">) {
  return (
    <main id="content" className="site-width pt-3">
      <Suspense fallback={<PersonSkeleton />}>
        <Person params={params} />
      </Suspense>
    </main>
  );
}

async function Person({ params }: Pick<PageProps<"/people/[handle]">, "params">) {
  const [profile, viewer] = await Promise.all([openProfile((await params).handle), currentAccount()]);
  const isMine = profile.accountId === viewer?.id;
  const [songs, counts, isFollowed] = await Promise.all([
    songsOf(profile, viewer?.id),
    followCounts(profile.accountId),
    viewer && !isMine ? isFollowing(viewer.id, profile.accountId) : false,
  ]);
  const address = `${SITE_URL}/people/${profile.handle}`;

  return (
    <>
      <StructuredData
        data={{
          "@type": "ProfilePage",
          mainEntity: {
            "@type": "Person",
            name: profile.name,
            alternateName: profile.handle,
            description: profile.bio || undefined,
            image: profile.picture ?? undefined,
            url: address,
          },
        }}
      />
      <ProfileCover
        cover={profile.cover}
        ownPicture={profile.coverPicture}
        sizes="(min-width: 1176px) 1136px, 100vw"
        preload
        className="h-[clamp(150px,22vw,264px)] rounded-2xl"
      />
      <header className="relative -mt-13 flex flex-wrap items-end gap-x-6 gap-y-4 px-3 sm:-mt-16 sm:px-7">
        <Avatar
          name={profile.name}
          picture={profile.picture}
          className="size-26 text-4xl ring-6 ring-(--color-web-page) sm:size-37 sm:text-6xl"
        />
        <div className="min-w-0 flex-[1_1_12rem] pb-1">
          <h1 className="page-title wrap-break-word">{profile.name}</h1>
          <p className="min-h-6 wrap-break-word text-muted-foreground">{profile.city}</p>
        </div>
        <div className="flex flex-wrap gap-2 pb-2">
          {isMine ? (
            <EditProfile profile={profile} songs={songs} primary />
          ) : (
            <FollowButton person={profile} isFollowed={isFollowed} />
          )}
          <ShareProfile name={profile.name} address={address} preview={`/people/${profile.handle}/picture`} />
        </div>
      </header>
      <div className="mt-7 grid gap-x-14 gap-y-8 lg:mt-11 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <section aria-label="Songs" className="min-w-0 max-lg:order-last">
          {songs.length > 0 ? (
            <SongList songs={songs} pinnedSong={profile.pinnedSong} />
          ) : isMine ? (
            <EmptyPage profile={profile} />
          ) : (
            <p className="text-muted-foreground">No songs yet.</p>
          )}
        </section>
        <About profile={profile} counts={counts} songs={songs} isMine={isMine} />
      </div>
      {!isMine && (
        <div className="-ms-4 mt-8">
          <ReportProfile handle={profile.handle} />
        </div>
      )}
    </>
  );
}

function About({
  profile,
  counts,
  songs,
  isMine,
}: {
  profile: Profile;
  counts: FollowCounts;
  songs: { genre: string }[];
  isMine: boolean;
}) {
  const genres = [...new Set(songs.map(({ genre }) => genre).filter(Boolean))].slice(0, 8);
  return (
    <aside aria-label={`About ${profile.name}`} className="flex min-w-0 flex-col items-start gap-5.5">
      <div className="flex gap-7">
        <PeopleDialog handle={profile.handle} which="followers" count={counts.followers} />
        <PeopleDialog handle={profile.handle} which="following" count={counts.following} />
        <p className="flex flex-col">
          <span className="text-2xl font-medium tabular-nums">{songs.length}</span>
          <span className="text-sm text-muted-foreground">{songs.length === 1 ? "song" : "songs"}</span>
        </p>
      </div>
      {isMine && (
        <Link href="/following" className="-my-2 flex min-h-9 items-center underline underline-offset-4">
          New songs from people you follow
        </Link>
      )}
      {profile.bio && <p className="text-pretty wrap-break-word whitespace-pre-line">{profile.bio}</p>}
      {profile.links.length > 0 && (
        <ul className="flex max-w-full flex-col">
          {profile.links.map((link) => (
            <li key={link}>
              <a
                href={link}
                target="_blank"
                rel="ugc nofollow noopener noreferrer"
                className="flex min-h-9 items-center gap-2 font-medium underline-offset-4 hover:underline"
              >
                <LinkIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{shortAddress(link)}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {genres.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm text-muted-foreground">Makes</h2>
          <ul className="flex flex-wrap gap-1.5">
            {genres.map((genre) => (
              <li key={genre} className="rounded-full bg-muted px-3 py-1 text-sm">
                {genre}
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}

/** What someone sees on their own page before their first song. */
function EmptyPage({ profile }: { profile: Profile }) {
  const steps = [
    { label: "Add a picture", isDone: profile.picture !== null },
    { label: "Say where you are", isDone: profile.city !== "" },
    { label: "Write a line about you", isDone: profile.bio !== "" },
  ];
  return (
    <div className="flex flex-col gap-9">
      <div className="rounded-2xl border border-dashed p-6 sm:p-8">
        <h2 className="text-xl font-medium">Your first song goes here</h2>
        <p className="mt-1.5 max-w-[48ch] text-pretty text-muted-foreground">
          {canPublishSongs(profile.accountId)
            ? "In Composer, open Export and choose Publish song. It takes the song you have open and gives it a page."
            : "Publishing songs isn’t open to everyone yet."}
        </p>
      </div>
      <section className="flex flex-col items-start gap-4">
        <h2 className="text-lg font-medium">Meanwhile, make the page yours</h2>
        <ul className="flex flex-col gap-2.5">
          {steps.map(({ label, isDone }) => (
            <li key={label} className="flex items-center gap-3">
              <span
                aria-hidden
                className={`flex size-5 items-center justify-center rounded-full border ${isDone ? "border-primary bg-primary text-primary-foreground" : ""}`}
              >
                {isDone && <CheckIcon className="size-3.5" />}
              </span>
              <span className={isDone ? "text-muted-foreground" : undefined}>
                {label}
                {isDone && <span className="sr-only">, done</span>}
              </span>
            </li>
          ))}
        </ul>
        <EditProfile profile={profile} songs={[]} />
      </section>
    </div>
  );
}

function PersonSkeleton() {
  return (
    <div role="status" aria-label="Loading the profile" className="flex min-h-svh flex-col gap-6">
      <Skeleton className="h-[clamp(150px,22vw,264px)] w-full rounded-2xl" />
      <Skeleton className="h-11 w-64 max-w-full" />
    </div>
  );
}
