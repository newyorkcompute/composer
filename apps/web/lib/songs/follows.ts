import "server-only";
import { z } from "zod";

import { serverClient } from "../supabase/clients";
import { PERSON_COLUMNS, personSchema } from "./profiles";

/** More than anyone would follow by hand. */
const MOST_FOLLOWED = 2000;
const MOST_LISTED = 100;

export interface FollowCounts {
  followers: number;
  following: number;
}

async function countWhere(column: "follower_id" | "followed_id", accountId: string): Promise<number> {
  const { count, error } = await serverClient()
    .from("follows")
    .select("*", { count: "exact", head: true })
    .eq(column, accountId);
  if (error) throw error;
  return count ?? 0;
}

export async function followCounts(accountId: string): Promise<FollowCounts> {
  const [followers, following] = await Promise.all([
    countWhere("followed_id", accountId),
    countWhere("follower_id", accountId),
  ]);
  return { followers, following };
}

/** Which of these people `viewerId` follows. */
async function followedAmong(viewerId: string, accountIds: string[]): Promise<Set<string>> {
  const { data, error } = await serverClient()
    .from("follows")
    .select("followed_id")
    .eq("follower_id", viewerId)
    .in("followed_id", accountIds);
  if (error) throw error;
  return new Set(data.map(({ followed_id }) => followed_id as string));
}

export const isFollowing = async (viewerId: string, accountId: string) =>
  (await followedAmong(viewerId, [accountId])).has(accountId);

/** False when they follow as many people as they can. */
export async function setFollow(followerId: string, followedId: string, isFollowed: boolean): Promise<boolean> {
  const table = serverClient().from("follows");
  const follow = { follower_id: followerId, followed_id: followedId };
  if (isFollowed && (await countWhere("follower_id", followerId)) >= MOST_FOLLOWED) return false;
  const { error } = isFollowed
    ? await table.upsert(follow, { onConflict: "follower_id,followed_id", ignoreDuplicates: true })
    : await table.delete().match(follow);
  if (error) throw error;
  return true;
}

const listedPersonSchema = personSchema.extend({ account_id: z.string(), city: z.string() });

export type ListedPerson = Omit<z.infer<typeof listedPersonSchema>, "account_id"> & {
  isFollowed: boolean;
  isViewer: boolean;
};

/** Newest first. Followers without a page of their own aren't in it. */
export async function peopleAround(
  accountId: string,
  which: keyof FollowCounts,
  viewerId: string | undefined,
): Promise<ListedPerson[]> {
  const [theirs, other] =
    which === "followers" ? (["followed_id", "follower_id"] as const) : (["follower_id", "followed_id"] as const);
  const client = serverClient();
  const { data: rows, error } = await client
    .from("follows")
    .select(other)
    .eq(theirs, accountId)
    .order("created_at", { ascending: false })
    .limit(MOST_LISTED);
  if (error) throw error;
  const ids = rows.map((row) => String(Object.values(row)[0]));
  if (ids.length === 0) return [];
  const [{ data, error: peopleError }, followed] = await Promise.all([
    client.from("profiles").select(`account_id, ${PERSON_COLUMNS}, city`).in("account_id", ids),
    viewerId ? followedAmong(viewerId, ids) : new Set<string>(),
  ]);
  if (peopleError) throw peopleError;
  return z
    .array(listedPersonSchema)
    .parse(data)
    .toSorted((a, b) => ids.indexOf(a.account_id) - ids.indexOf(b.account_id))
    .map(({ account_id: id, ...person }) => ({ ...person, isFollowed: followed.has(id), isViewer: id === viewerId }));
}
