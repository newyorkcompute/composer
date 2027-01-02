import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache, Suspense, type CSSProperties } from "react";
import googleLogo from "@composer/ui/company-logos/google.svg";
import { CompanyLogo } from "@composer/ui/components/company-logo";
import { Avatar } from "@composer/ui/components/avatar";
import { Skeleton } from "@composer/ui/components/skeleton";
import type { MusicCompany } from "@composer/cloud/songs-contract";

import { Page } from "@/components/Page";
import { Comments } from "@/components/songs/Comments";
import { ChangeCover } from "@/components/songs/ChangeCover";
import { CoverPicture } from "@/components/songs/CoverPicture";
import { DeleteSongButton } from "@/components/songs/DeleteSongButton";
import { LikeButton } from "@/components/songs/LikeButton";
import { ReportSong } from "@/components/songs/ReportDialog";
import { ShareButton } from "@/components/songs/ShareButton";
import { ProfileLink, SongLink } from "@/components/songs/links";
import type { PlayerSong } from "@/components/songs/Player";
import { SharedPicture } from "@/components/songs/SharedPicture";
import { songTime } from "@/components/songs/song-time";
import { SongPlayback } from "@/components/songs/SongPlayback";
import { FollowButton } from "@/components/songs/FollowButton";
import { PlayButton, SongWave } from "@/components/songs/SongPlayer";
import { currentAccount } from "@/lib/account";
import { commentsOn, type SongComment } from "@/lib/songs/comments";
import { dayOf } from "@/lib/songs/day-of";
import { profileOf, type Person } from "@/lib/songs/profiles";
import { publicSong } from "@/lib/songs/public-pages";
import { songsAreOn } from "@/lib/songs/settings";
import { X_PREVIEW } from "@/lib/site";
import { isFollowing } from "@/lib/songs/follows";
import { likes, type Song, type SongSummary } from "@/lib/songs/songs";

const COMPANY_NAMES: Record<MusicCompany, string> = {
  google: "Google Lyria",
  elevenlabs: "ElevenLabs",
  acemusic: "ACE Music",
  mureka: "Mureka",
  openai: "ChatGPT Sound",
};

/**
 * Next.js keeps pages that open later only if the build makes one too. Nobody has this address, so the build needs no
 * database.
 */
export function generateStaticParams() {
  return [{ id: "-" }];
}

/** The page and its title both need it. */
const openPage = cache(async (params: PageProps<"/songs/[id]">["params"]) => {
  // First, because the build doesn't know it, and so can't keep an answer from before songs were on.
  const { id } = await params;
  return (songsAreOn() ? await publicSong(id) : null) ?? notFound();
});

export async function generateMetadata({ params }: PageProps<"/songs/[id]">): Promise<Metadata> {
  const { id, title, description, is_listed, cover, cover_picture, profiles: artist } = (await openPage(params)).song;
  // With the cover in its address, or sites and caches would show the old one after a change.
  const version = cover_picture?.split("/").at(-1) ?? cover;
  const images = { url: `/songs/${id}/picture?cover=${version}`, width: 1200, height: 630, alt: `${title} by ${artist.name}` };
  const text = description || `A song by ${artist.name}, made in Composer.`;
  return {
    title: `${title} by ${artist.name}`,
    description: text,
    // Someone who picked "only people with the link" doesn't want it in a search.
    robots: is_listed ? undefined : { index: false },
    openGraph: { type: "music.song", title: `${title} by ${artist.name}`, description: text, images },
    twitter: { ...X_PREVIEW, images },
  };
}

/**
 * The same for everyone, so Next.js can keep it. What depends on the viewer has a `<Suspense>` of its own. The rest has
 * none around it: React would then send its skeleton first even when the page is ready, and show the page 0.3 s later.
 */
export default async function SongPage({ params }: PageProps<"/songs/[id]">) {
  const { song, comments, more, followers } = await openPage(params);
  const artist = song.profiles;
  const marks = comments.map(({ id, author, text, seconds }) => ({ id, name: author.name, text, seconds }));

  return (
    <Page className="site-width pt-[clamp(28px,4vw,56px)]">
      <SongPlayback song={playerSong(song)}>
        <div className="flex flex-col gap-10">
          <header
            className="song-stage grid items-center gap-x-10 gap-y-6 p-4.5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_19.5rem]"
            style={{ "--cover-color": stageColor(song) } as CSSProperties}
          >
            <SharedPicture of={`song-${song.id}`}>
              <CoverPicture
                song={song}
                preload
                sizes="(min-width: 1024px) 312px, 240px"
                className="aspect-square w-60 max-w-full rounded-xl object-cover lg:order-last lg:w-full"
              />
            </SharedPicture>
            <div className="flex min-w-0 flex-col gap-8 lg:self-stretch">
              <div className="flex items-center gap-4.5">
                <PlayButton />
                <div className="min-w-0">
                  <h1 className="page-title wrap-break-word">{song.title}</h1>
                  <ProfileLink
                    handle={artist.handle}
                    className="-mb-2 inline-flex min-h-9 items-center text-lg wrap-break-word underline-offset-4 hover:underline"
                  >
                    {artist.name}
                  </ProfileLink>
                </div>
              </div>
              <div className="mt-auto">
                <SongWave marks={marks} />
              </div>
            </div>
          </header>

          <div className="grid gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1fr)_19.5rem]">
            <div className="flex min-w-0 flex-col gap-9">
              <div className="flex flex-wrap items-center gap-2">
                <Suspense fallback={<LikeButton songId={song.id} isLiked={false} count={song.song_likes} waits />}>
                  <ViewerLikeButton song={song} />
                </Suspense>
                <ShareButton />
                <Suspense>
                  <OwnerButtons song={song} />
                </Suspense>
                <time dateTime={song.published_at} className="ms-auto text-sm text-muted-foreground">
                  {dayOf(song.published_at)}
                </time>
              </div>
              {!song.is_listed && (
                <p className="text-sm text-muted-foreground">Only people with the link can find this song.</p>
              )}
              <SongNotes song={song} />
              <Suspense fallback={<Comments song={song} comments={comments} viewer="loading" />}>
                <ViewerComments song={song} comments={comments} />
              </Suspense>
            </div>
            <div className="flex min-w-0 flex-col gap-9">
              <Artist song={song} followers={followers} />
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
              <div className="-ms-4 min-h-11">
                <Suspense>
                  <ViewerReport song={song} />
                </Suspense>
              </div>
            </div>
          </div>
        </div>
      </SongPlayback>
    </Page>
  );
}

/** Only what the player shows, as all of it is sent to the browser. */
function playerSong({ id, title, cover, cover_picture, seconds, loudness, profiles }: Song): PlayerSong {
  return { id, title, cover, cover_picture, seconds, loudness, artist: { name: profiles.name } };
}

/** Behind the song: from their own picture, or the one that goes with ours. */
const stageColor = ({ cover, cover_picture, cover_color }: Song) =>
  (cover_picture && cover_color) || `var(--color-cover-${cover})`;

const isMine = async (song: Song) => (await currentAccount())?.id === song.account_id;

async function ViewerLikeButton({ song }: { song: Song }) {
  const viewer = await currentAccount();
  const isLiked = viewer ? await likes(viewer.id, song.id) : false;
  return <LikeButton songId={song.id} isLiked={isLiked} count={song.song_likes} />;
}

async function OwnerButtons({ song }: { song: Song }) {
  if (!(await isMine(song))) return null;
  const { id, cover, cover_picture } = song;
  return (
    <>
      <ChangeCover song={{ id, cover, cover_picture }} />
      <DeleteSongButton songId={id} />
    </>
  );
}

async function ViewerReport({ song }: { song: Song }) {
  return (await isMine(song)) ? null : <ReportSong songId={song.id} />;
}

async function ViewerFollowButton({ song }: { song: Song }) {
  const viewer = await currentAccount();
  if (viewer?.id === song.account_id) return null;
  const { handle, name } = song.profiles;
  const isFollowed = viewer ? await isFollowing(viewer.id, song.account_id) : false;
  return <FollowButton person={{ handle, name }} isFollowed={isFollowed} />;
}

/** With the comments that wait for the artist, if the viewer is the artist or wrote them. */
async function ViewerComments({ song, comments }: { song: Song; comments: SongComment[] }) {
  const viewer = await currentAccount();
  if (!viewer) return <Comments song={song} comments={comments} viewer={null} />;
  const [theirs, profile] = await Promise.all([commentsOn(song, viewer.id), profileOf(viewer.id)]);
  return <Comments song={song} comments={theirs} viewer={{ id: viewer.id, hasProfile: profile !== null }} />;
}

function OtherSong({ song }: { song: SongSummary }) {
  return (
    <li>
      <SongLink id={song.id} className="group flex items-center gap-3 py-2">
        <SharedPicture of={`song-${song.id}`}>
          <CoverPicture
            song={song}
            sizes="56px"
            className="size-14 shrink-0 rounded-lg border object-cover"
          />
        </SharedPicture>
        <span className="min-w-0">
          <span className="block font-medium wrap-break-word underline-offset-4 group-hover:underline">{song.title}</span>
          <span className="text-sm text-muted-foreground tabular-nums">
            {[song.genre, songTime(song.seconds)].filter(Boolean).join(", ")}
          </span>
        </span>
      </SongLink>
    </li>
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

function Artist({ song, followers }: { song: Song; followers: number }) {
  const person: Person = song.profiles;
  return (
    <section aria-label="Artist" className="flex items-center gap-3.5">
      <SharedPicture of={`person-${person.handle}`}>
        <Avatar name={person.name} picture={person.picture} className="size-14 text-xl" />
      </SharedPicture>
      <div className="min-w-0 flex-1 leading-snug">
        <ProfileLink
          handle={person.handle}
          className="text-lg font-medium wrap-break-word underline-offset-4 hover:underline"
        >
          {person.name}
        </ProfileLink>
        <p className="text-sm text-muted-foreground tabular-nums">
          {followers} {followers === 1 ? "follower" : "followers"}
        </p>
      </div>
      <Suspense fallback={<Skeleton className="h-11 w-26 rounded-full pointer-fine:h-9" />}>
        <ViewerFollowButton song={song} />
      </Suspense>
    </section>
  );
}
