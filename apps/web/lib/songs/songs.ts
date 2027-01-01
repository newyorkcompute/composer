import "server-only";
import { randomBytes } from "node:crypto";
import { cacheLife } from "next/cache";
import { MUSIC_COMPANIES, SONG_COVERS, type PublishSongRequest, type SongUpload } from "@composer/cloud/songs-contract";
import { z } from "zod";

import { callDatabase, serverClient } from "../supabase/clients";
import { dayOf } from "./day-of";
import { PERSON_COLUMNS, personSchema, type Profile } from "./profiles";

/** Long enough to hear a song and pause it for a while. After a takedown, a page that is open can play it until then. */
const AUDIO_LINK_SECONDS = 3600;

const countSchema = z.tuple([z.object({ count: z.number() })]).transform(([{ count }]) => count);

const summarySchema = z.object({
  id: z.string(),
  title: z.string(),
  cover: z.enum(SONG_COVERS),
  seconds: z.number(),
  genre: z.string(),
  song_likes: countSchema,
});
export type SongSummary = z.infer<typeof summarySchema>;

const songSchema = summarySchema.extend({
  account_id: z.string(),
  description: z.string(),
  lyrics: z.string(),
  loudness: z.array(z.number()),
  ai_companies: z.array(z.enum(MUSIC_COMPANIES)),
  is_listed: z.boolean(),
  published_at: z.string(),
  profiles: personSchema,
});
export type Song = z.infer<typeof songSchema>;

const SUMMARY_COLUMNS = "id, title, cover, seconds, genre, song_likes(count)";

/** A song that plays in a list. */
const listedSongSchema = summarySchema
  .extend({
    loudness: z.array(z.number()),
    published_at: z.string(),
    is_listed: z.boolean(),
    song_comments: countSchema,
    profiles: personSchema,
  })
  .transform(({ song_likes: likes, song_comments: comments, profiles: artist, published_at: publishedAt, is_listed: isListed, ...song }) => ({
    ...song,
    artist,
    likes,
    comments,
    day: dayOf(publishedAt),
    isListed,
  }));
export type ListedSong = z.infer<typeof listedSongSchema> & { isLiked: boolean };

const songFiles = () => serverClient().storage.from("songs");
const fileOf = (songId: string) => `${songId}.mp3`;

/** Songs that wait for their file or were taken down don't exist for anyone. */
export async function songById(id: string): Promise<Song | null> {
  const { data, error } = await serverClient()
    .from("songs")
    .select(
      `${SUMMARY_COLUMNS}, account_id, description, lyrics, loudness, ai_companies, is_listed, published_at, profiles(${PERSON_COLUMNS})`,
    )
    .eq("id", id)
    .not("published_at", "is", null)
    .is("hidden_at", null)
    .maybeSingle();
  if (error) throw error;
  return data && songSchema.parse(data);
}

/** The artist's newest songs besides this one, without those that only people with the link can find. */
export async function moreByArtist(song: Song): Promise<SongSummary[]> {
  const { data, error } = await serverClient()
    .from("songs")
    .select(SUMMARY_COLUMNS)
    .eq("account_id", song.account_id)
    .neq("id", song.id)
    .eq("is_listed", true)
    .not("published_at", "is", null)
    .is("hidden_at", null)
    .order("published_at", { ascending: false })
    .limit(5);
  if (error) throw error;
  return z.array(summarySchema).parse(data);
}

const MOST_IN_A_LIST = 200;

/** Songs that are on the site, newest first, to play in a list. */
const listedSongs = (artist = `profiles(${PERSON_COLUMNS})`) =>
  serverClient()
    .from("songs")
    .select(`${SUMMARY_COLUMNS}, loudness, published_at, is_listed, song_comments(count), ${artist}`)
    // Comments that wait don't count.
    .not("song_comments.posted_at", "is", null)
    .not("published_at", "is", null)
    .is("hidden_at", null)
    .order("published_at", { ascending: false });

async function withLikes(rows: unknown, viewerId: string | undefined): Promise<ListedSong[]> {
  const songs = z.array(listedSongSchema).parse(rows);
  if (!viewerId || songs.length === 0) return songs.map((song) => ({ ...song, isLiked: false }));
  const { data, error } = await serverClient()
    .from("song_likes")
    .select("song_id")
    .eq("account_id", viewerId)
    .in("song_id", songs.map(({ id }) => id));
  if (error) throw error;
  const liked = new Set(data.map(({ song_id }) => song_id as string));
  return songs.map((song) => ({ ...song, isLiked: liked.has(song.id) }));
}

/** Someone's songs, the one they picked first. Songs that only people with the link can find are there just for them. */
export async function songsOf(
  { accountId, pinnedSong }: Pick<Profile, "accountId" | "pinnedSong">,
  viewerId: string | undefined,
): Promise<ListedSong[]> {
  let query = listedSongs().eq("account_id", accountId);
  if (viewerId !== accountId) query = query.eq("is_listed", true);
  const { data, error } = await query.limit(MOST_IN_A_LIST);
  if (error) throw error;
  const songs = await withLikes(data, viewerId);
  return songs.toSorted((a, b) => Number(b.id === pinnedSong) - Number(a.id === pinnedSong));
}

/** The newest songs from everyone that someone follows. */
export async function songsFromFollowed(accountId: string): Promise<ListedSong[]> {
  const { data, error } = await listedSongs(
    `profiles!inner(${PERSON_COLUMNS}, follows!follows_followed_id_fkey!inner(follower_id))`,
  )
    .eq("profiles.follows.follower_id", accountId)
    .eq("is_listed", true)
    .limit(50);
  if (error) throw error;
  return withLikes(data, accountId);
}

const searchSongSchema = z
  .object({ id: z.string(), published_at: z.string(), profiles: z.object({ handle: z.string() }) })
  .transform(({ id, published_at, profiles }) => ({ id, publishedAt: published_at, handle: profiles.handle }));

/** The songs that search engines may list, newest first. Supabase gives at most 1,000 rows at a time. */
export async function songsForSearch(): Promise<z.infer<typeof searchSongSchema>[]> {
  "use cache";
  cacheLife("hours");
  const { data, error } = await serverClient()
    .from("songs")
    .select("id, published_at, profiles(handle)")
    .eq("is_listed", true)
    .not("published_at", "is", null)
    .is("hidden_at", null)
    .order("published_at", { ascending: false })
    .limit(1000);
  if (error) throw error;
  return z.array(searchSongSchema).parse(data);
}

/** Saves a song that waits for its file, or returns null when they have published too many today. */
export async function startSong(accountId: string, song: PublishSongRequest): Promise<SongUpload | null> {
  const id = randomBytes(8).toString("base64url");
  const isSaved = await callDatabase("start_song", {
    p_account: accountId,
    p_song: {
      id,
      title: song.title,
      description: song.description,
      lyrics: song.lyrics,
      genre: song.genre,
      cover: song.cover,
      seconds: song.seconds,
      loudness: song.loudness,
      ai_companies: song.aiCompanies,
      is_listed: song.isListed,
    },
  });
  if (!isSaved) return null;
  const { data, error } = await songFiles().createSignedUploadUrl(fileOf(id));
  if (error) throw error;
  return { id, uploadUrl: data.signedUrl };
}

/** Puts a song on the site once its file is there. False if it isn't, or the song is someone else's. */
export async function finishSong(accountId: string, songId: string): Promise<boolean> {
  const { data: hasFile } = await songFiles().exists(fileOf(songId));
  if (!hasFile) return false;
  const { data, error } = await serverClient()
    .from("songs")
    .update({ published_at: new Date().toISOString() })
    .eq("id", songId)
    .eq("account_id", accountId)
    .is("published_at", null)
    .select("id");
  if (error) throw error;
  if (data.length > 0) return true;
  // The app asks again when it missed the first answer.
  return (await songById(songId))?.account_id === accountId;
}

/** The files go first: if that fails, the songs are still there to try again. */
async function deleteSongs(songIds: string[]): Promise<void> {
  const { error: fileError } = await songFiles().remove(songIds.map(fileOf));
  if (fileError) throw fileError;
  const { error } = await serverClient().from("songs").delete().in("id", songIds);
  if (error) throw error;
}

export const deleteSong = (songId: string) => deleteSongs([songId]);

/** Also those that wait for their file or were taken down. */
export async function deleteSongsOf(accountId: string): Promise<void> {
  for (;;) {
    const { data, error } = await serverClient().from("songs").select("id").eq("account_id", accountId).limit(100);
    if (error) throw error;
    if (data.length === 0) return;
    await deleteSongs(data.map(({ id }) => id));
  }
}

/** An address that plays the song for a while. */
export async function audioLink(songId: string): Promise<string> {
  const { data, error } = await songFiles().createSignedUrl(fileOf(songId), AUDIO_LINK_SECONDS);
  if (error) throw error;
  return data.signedUrl;
}

export async function likes(accountId: string, songId: string): Promise<boolean> {
  const { data, error } = await serverClient()
    .from("song_likes")
    .select("song_id")
    .eq("song_id", songId)
    .eq("account_id", accountId)
    .maybeSingle();
  if (error) throw error;
  return data !== null;
}

export async function setLike(accountId: string, songId: string, isLiked: boolean): Promise<void> {
  const table = serverClient().from("song_likes");
  const like = { song_id: songId, account_id: accountId };
  const { error } = isLiked
    ? await table.upsert(like, { onConflict: "song_id,account_id", ignoreDuplicates: true })
    : await table.delete().match(like);
  if (error) throw error;
}
