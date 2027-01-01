import { CheckIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { Avatar } from "@composer/ui/components/avatar";
import { Skeleton } from "@composer/ui/components/skeleton";

import { Page } from "@/components/Page";
import { EditProfile } from "@/components/songs/EditProfile";
import { FollowButton } from "@/components/songs/FollowButton";
import { LinkSiteLogo } from "@/components/songs/LinkSiteLogo";
import { PeopleDialog } from "@/components/songs/PeopleDialog";
import { PictureMissing } from "@/components/songs/PictureMissing";
import { ProfileCover } from "@/components/songs/ProfileCover";
import { ReportProfile } from "@/components/songs/ReportDialog";
import { SharedPicture } from "@/components/songs/SharedPicture";
import { ShareProfile } from "@/components/songs/ShareProfile";
import { SongList } from "@/components/songs/SongList";
import { StructuredData } from "@/components/StructuredData";
import { currentAccount } from "@/lib/account";
import { SITE_URL } from "@/lib/site";
import { isFollowing, type FollowCounts } from "@/lib/songs/follows";
import { personPath } from "@/lib/songs/handles";
import { LINK_SITES, linkText, siteOf } from "@/lib/songs/link-sites";
import type { Profile } from "@/lib/songs/profiles";
import { publicProfile } from "@/lib/songs/public-pages";
import { canPublishSongs, songsAreOn } from "@/lib/songs/settings";
import { songsOf, type ListedSong } from "@/lib/songs/songs";

/**
 * Next.js keeps pages that open later only if the build makes one too. Nobody has this address, so the build needs no
 * database.
 */
export function generateStaticParams() {
  return [{ handle: "-" }];
}

/** The page and its title both need it. */
const openPage = cache(async (params: PageProps<"/[handle]">["params"]) => {
  // First, because the build doesn't know it, and so can't keep an answer from before songs were on.
  const { handle } = await params;
  return (songsAreOn() ? await publicProfile(handle) : null) ?? notFound();
});

/** With the viewer's likes. On their own page, also the songs that only people with the link can find. */
const songsFor = cache(async (profile: Profile, songs: ListedSong[]) => {
  const viewer = await currentAccount();
  return viewer ? songsOf(profile, viewer.id) : songs;
});

const isMine = async (profile: Profile) => (await currentAccount())?.id === profile.accountId;

export async function generateMetadata({ params }: PageProps<"/[handle]">): Promise<Metadata> {
  const { handle, name, bio } = (await openPage(params)).profile;
  const images = [{ url: `${personPath(handle)}/picture`, width: 1200, height: 630 }];
  return {
    title: name,
    description: bio || `Songs by ${name}, made in Composer.`,
    openGraph: { type: "profile", images },
    twitter: { card: "summary_large_image", images },
  };
}

/**
 * The same for everyone, so Next.js can keep it. What depends on the viewer has a `<Suspense>` of its own. The rest has
 * none around it: React would then send its skeleton first even when the page is ready, and show the page 0.3 s later.
 */
export default async function PersonPage({ params }: PageProps<"/[handle]">) {
  const { profile, songs, counts } = await openPage(params);
  const address = SITE_URL + personPath(profile.handle);

  return (
    <Page className="site-width pt-3">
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
        <SharedPicture of={`person-${profile.handle}`}>
          <Avatar
            name={profile.name}
            picture={profile.picture}
            className="size-26 text-4xl ring-6 ring-(--color-web-page) sm:size-37 sm:text-6xl"
          />
        </SharedPicture>
        <div className="min-w-0 flex-[1_1_12rem] pb-1">
          <h1 className="page-title wrap-break-word">{profile.name}</h1>
          <p className="min-h-6 wrap-break-word text-muted-foreground">{profile.city}</p>
        </div>
        <div className="flex flex-wrap gap-2 pb-2">
          <Suspense fallback={<Skeleton className="h-11 w-26 rounded-full pointer-fine:h-9" />}>
            <MainButton profile={profile} songs={songs} />
          </Suspense>
          <ShareProfile name={profile.name} address={address} preview={`${personPath(profile.handle)}/picture`} />
        </div>
      </header>
      <Suspense>
        <NewPageNote profile={profile} />
      </Suspense>
      <div className="mt-7 grid gap-x-14 gap-y-8 lg:mt-11 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <section aria-label="Songs" className="min-w-0 max-lg:order-last">
          <Suspense fallback={<Songs profile={profile} songs={songs} waits />}>
            <ViewerSongs profile={profile} songs={songs} />
          </Suspense>
        </section>
        <About profile={profile} counts={counts} songs={songs} />
      </div>
      <div className="-ms-4 mt-8 min-h-11">
        <Suspense>
          <Report profile={profile} />
        </Suspense>
      </div>
    </Page>
  );
}

interface ProfileSongs {
  profile: Profile;
  songs: ListedSong[];
}

async function MainButton({ profile, songs }: ProfileSongs) {
  const viewer = await currentAccount();
  if (viewer?.id === profile.accountId) {
    return <EditProfile profile={profile} songs={await songsFor(profile, songs)} googlePicture={viewer.picture} primary />;
  }
  const { accountId, handle, name } = profile;
  return <FollowButton person={{ handle, name }} isFollowed={viewer ? await isFollowing(viewer.id, accountId) : false} />;
}

function Songs({ profile, songs, waits }: ProfileSongs & { waits?: boolean }) {
  return songs.length > 0 ? (
    <SongList songs={songs} pinnedSong={profile.pinnedSong} waits={waits} />
  ) : (
    <p className="text-muted-foreground">No songs yet.</p>
  );
}

async function ViewerSongs({ profile, songs }: ProfileSongs) {
  const theirs = await songsFor(profile, songs);
  if (theirs.length === 0 && (await isMine(profile))) {
    return <EmptyPage profile={profile} googlePicture={(await currentAccount())?.picture} />;
  }
  return <Songs profile={profile} songs={theirs} />;
}

async function NewPageNote({ profile }: { profile: Profile }) {
  return profile.picture === null && (await isMine(profile)) ? <PictureMissing /> : null;
}

async function Report({ profile }: { profile: Profile }) {
  return (await isMine(profile)) ? null : <ReportProfile handle={profile.handle} />;
}

async function FollowingLink({ profile }: { profile: Profile }) {
  if (!(await isMine(profile))) return null;
  return (
    <Link href="/following" className="-my-2 flex min-h-9 items-center underline underline-offset-4">
      New songs from people you follow
    </Link>
  );
}

function About({
  profile,
  counts,
  songs,
}: {
  profile: Profile;
  counts: FollowCounts;
  songs: { genre: string }[];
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
      <Suspense>
        <FollowingLink profile={profile} />
      </Suspense>
      {profile.bio && <p className="text-pretty wrap-break-word whitespace-pre-line">{profile.bio}</p>}
      {profile.links.length > 0 && (
        <ul className="flex max-w-full flex-col">
          {profile.links.map((link) => (
            <ProfileLinkItem key={link} link={link} />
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

/** With the logo of the site that the link really leads to, whatever its text says. */
function ProfileLinkItem({ link }: { link: string }) {
  const site = siteOf(link);
  return (
    <li>
      <a
        href={link}
        target="_blank"
        rel="ugc nofollow noopener noreferrer"
        className="flex min-h-9 items-center gap-2.5 font-medium underline-offset-4 hover:underline"
      >
        <LinkSiteLogo site={site} className="size-4 shrink-0 text-muted-foreground" />
        {site && <span className="sr-only">{LINK_SITES[site].name}: </span>}
        <span className="truncate">{linkText(link)}</span>
      </a>
    </li>
  );
}

/** What someone sees on their own page before their first song. */
function EmptyPage({ profile, googlePicture }: { profile: Profile; googlePicture?: string }) {
  const steps = [
    { label: "Add a picture", isDone: profile.picture !== null },
    { label: "Say where you are", isDone: profile.city !== "" },
    { label: "Write a line about you", isDone: profile.bio !== "" },
    { label: "Link to where else people can find you", isDone: profile.links.length > 0 },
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
        <EditProfile profile={profile} songs={[]} googlePicture={googlePicture} />
      </section>
    </div>
  );
}
