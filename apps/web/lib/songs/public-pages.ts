import "server-only";
import { cacheLife, cacheTag } from "next/cache";

import { accountTag, ALL_ACCOUNTS_TAG, NOT_FOUND_TAG } from "./account-tag";
import { commentsOn, type SongComment } from "./comments";
import { followCounts, type FollowCounts } from "./follows";
import { profileAt, type Profile } from "./profiles";
import { moreByArtist, songById, songsOf, type ListedSong, type Song, type SongSummary } from "./songs";

/**
 * In seconds. What someone changes on the site shows at once, through `accountTag`. This is for changes made in the
 * database, such as a takedown: a visit more than a minute later can still get the old page, and makes a new one for
 * the next visit.
 */
const LIFE = { stale: 60, revalidate: 60, expire: 86_400 };

/** Next.js ignores more than 128. */
const MOST_TAGS = 128;

function notFound() {
  cacheTag(NOT_FOUND_TAG);
  return null;
}

interface PublicProfile {
  profile: Profile;
  songs: ListedSong[];
  counts: FollowCounts;
}

/** What everyone sees on someone's page. Only for showing it: before a change, read the database. */
export async function publicProfile(handle: string): Promise<PublicProfile | null> {
  "use cache";
  cacheLife(LIFE);
  const profile = await profileAt(handle);
  if (!profile) return notFound();
  cacheTag(ALL_ACCOUNTS_TAG, accountTag(profile.accountId));
  const [songs, counts] = await Promise.all([songsOf(profile, undefined), followCounts(profile.accountId)]);
  return { profile, songs, counts };
}

interface PublicSong {
  song: Song;
  comments: SongComment[];
  more: SongSummary[];
  followers: number;
}

/** What everyone sees on a song's page. Only for showing it: before a change or playing it, read the database. */
export async function publicSong(id: string): Promise<PublicSong | null> {
  "use cache";
  cacheLife(LIFE);
  const song = await songById(id);
  if (!song) return notFound();
  const [comments, more, { followers }] = await Promise.all([
    commentsOn(song, undefined),
    moreByArtist(song),
    followCounts(song.account_id),
  ]);
  // Also who commented, since their name and picture can change.
  const people = new Set([song.account_id, ...comments.map(({ authorId }) => authorId)]);
  cacheTag(...[ALL_ACCOUNTS_TAG, ...[...people].map(accountTag)].slice(0, MOST_TAGS));
  return { song, comments, more, followers };
}
