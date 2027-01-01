import "server-only";
import { z } from "zod";

import { callDatabase, serverClient } from "../supabase/clients";
import { shouldWait } from "./comment-check";
import { PERSON_COLUMNS, personSchema } from "./profiles";
import type { Song } from "./songs";

const MOST_SHOWN = 300;

const commentSchema = z
  .object({
    id: z.uuid(),
    account_id: z.string(),
    at_seconds: z.number(),
    text: z.string(),
    posted_at: z.string().nullable(),
    profiles: personSchema,
  })
  .transform((row) => ({
    id: row.id,
    authorId: row.account_id,
    author: row.profiles,
    seconds: row.at_seconds,
    text: row.text,
    isWaiting: row.posted_at === null,
  }));
export type SongComment = z.infer<typeof commentSchema>;

/** Newest first. A comment that waits is only there for whoever wrote it, and for the song's owner. */
export async function commentsOn(song: Song, viewerId: string | undefined): Promise<SongComment[]> {
  let query = serverClient()
    .from("song_comments")
    .select(`id, account_id, at_seconds, text, posted_at, profiles(${PERSON_COLUMNS})`)
    .eq("song_id", song.id);
  if (!viewerId) query = query.not("posted_at", "is", null);
  else if (viewerId !== song.account_id) query = query.or(`posted_at.not.is.null,account_id.eq.${viewerId}`);
  const { data, error } = await query.order("created_at", { ascending: false }).limit(MOST_SHOWN);
  if (error) throw error;
  return z.array(commentSchema).parse(data);
}

/** Whether everyone can see this comment. */
export async function isPosted(songId: string, commentId: string): Promise<boolean> {
  const { data, error } = await serverClient()
    .from("song_comments")
    .select("id")
    .eq("id", commentId)
    .eq("song_id", songId)
    .not("posted_at", "is", null)
    .maybeSingle();
  if (error) throw error;
  return data !== null;
}

/** Posts a comment, or leaves it waiting for the song's owner. Null when they have commented too much. */
export async function addComment(
  accountId: string,
  song: Song,
  { seconds, text }: { seconds: number; text: string },
): Promise<"posted" | "waiting" | null> {
  const id = await callDatabase("start_comment", {
    p_account: accountId,
    p_song: song.id,
    p_at: Math.min(seconds, song.seconds),
    p_text: text,
  });
  if (typeof id !== "string") return null;
  // Nobody else would look at what the owner writes.
  if (accountId !== song.account_id && (await shouldWait(text, song.title))) return "waiting";
  await postComment(song.id, id);
  return "posted";
}

export async function postComment(songId: string, commentId: string): Promise<void> {
  const { error } = await serverClient()
    .from("song_comments")
    .update({ posted_at: new Date().toISOString() })
    .eq("id", commentId)
    .eq("song_id", songId)
    .is("posted_at", null);
  if (error) throw error;
}

/** The song's owner can delete every comment on it, and others only their own. */
export async function deleteComment(accountId: string, song: Song, commentId: string): Promise<void> {
  let query = serverClient().from("song_comments").delete().eq("id", commentId).eq("song_id", song.id);
  if (accountId !== song.account_id) query = query.eq("account_id", accountId);
  const { error } = await query;
  if (error) throw error;
}
