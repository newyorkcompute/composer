import "server-only";
import { randomBytes } from "node:crypto";
import { cacheLife } from "next/cache";
import { SONG_COVERS, type SongCover } from "@composer/cloud/song-covers";
import { MUSIC_COMPANIES, type PublishSongRequest, type SongUpload } from "@composer/cloud/songs-contract";
import { z } from "zod";

import { callDatabase, serverClient } from "../supabase/clients";
import { dayOf } from "./day-of";
import { deletePictures, saveSongCover, type OwnCover } from "./pictures";
import { PERSON_COLUMNS, personSchema, pictureSchema, type Profile } from "./profiles";

/** Long enough to hear a song and pause it for a while. After a takedown, a page that is open can play it until then. */
const AUDIO_LINK_SECONDS = 3600;

const countSchema = z.tuple([z.object({ count: z.number() })]).transform(([{ count }]) => count);

const summarySchema = z.object({
  id: z.string(),
  title: z.string(),
  /** One of ours, which shows when there is no picture of their own. */
  cover: z.enum(SONG_COVERS),
  cover_picture: pictureSchema,
  cover_color: z.string().nullable(),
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

const SUMMARY_COLUMNS = "id, title, cover, cover_picture, cover_color, seconds, genre, song_likes(count)";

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

interface CoverFile {
  cover_picture: string | null;
}
const NO_OWN_COVER: Record<keyof OwnCover, null> = { cover_picture: null, cover_color: null };

const deleteCovers = (songs: CoverFile[]) =>
  deletePictures(songs.flatMap(({ cover_picture: file }) => (file ? [file] : [])));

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

/**
 * Saves a song that waits for its file, or returns null when they have published too many today. Throws a
 * `PictureProblem` if their own cover can't be used.
 */
export async function startSong(accountId: string, song: PublishSongRequest): Promise<SongUpload | null> {
  const id = randomBytes(8).toString("base64url");
  const ownCover = song.coverPicture
    ? await saveSongCover(accountId, new Blob([Buffer.from(song.coverPicture, "base64")]))
    : NO_OWN_COVER;
  const isSaved = await callDatabase("start_song", {
    p_account: accountId,
    p_song: {
      ...ownCover,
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
  }).catch(async (error: unknown) => {
    await deleteCovers([ownCover]);
    throw error;
  });
  if (!isSaved) {
    await deleteCovers([ownCover]);
    return null;
  }
  const { data, error } = await songFiles().createSignedUploadUrl(fileOf(id));
  if (error) throw error;
  return { id, uploadUrl: data.signedUrl };
}

/**
 * Changes a song's cover to one of ours or a new picture. Throws a `PictureProblem` if the picture can't be used.
 * Another tab can save at the same time, so this only writes over the file that it has read. Otherwise it would leave
 * one that nobody deletes.
 */
export async function changeCover(accountId: string, songId: string, next: SongCover | File): Promise<void> {
  const changes =
    typeof next === "string" ? { cover: next, ...NO_OWN_COVER } : await saveSongCover(accountId, next);
  let before: CoverFile;
  try {
    before = await replaceCover(songId, changes);
  } catch (error) {
    if (!(await mayShow(changes))) await deleteCovers([changes]);
    throw error;
  }
  await deleteCovers([before]);
}

/** Whether a song may show this file. An update can have worked although its answer got lost. */
async function mayShow({ cover_picture: file }: CoverFile): Promise<boolean> {
  if (!file) return false;
  const { data, error } = await serverClient().from("songs").select("id").eq("cover_picture", file);
  return error !== null || data.length > 0;
}

async function replaceCover(songId: string, changes: CoverFile): Promise<CoverFile> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { data: before, error: readError } = await serverClient()
      .from("songs")
      .select("cover_picture")
      .eq("id", songId)
      .maybeSingle<CoverFile>();
    if (readError) throw readError;
    if (!before) break;
    const update = serverClient().from("songs").update(changes).eq("id", songId);
    if (before.cover_picture) update.eq("cover_picture", before.cover_picture);
    else update.is("cover_picture", null);
    const { data, error } = await update.select("id");
    if (error) throw error;
    if (data.length > 0) return before;
  }
  throw new Error("The song was deleted, or its cover kept changing, during the save");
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
async function deleteSongs(songs: (CoverFile & { id: string })[]): Promise<void> {
  const songIds = songs.map(({ id }) => id);
  const { error: fileError } = await songFiles().remove(songIds.map(fileOf));
  if (fileError) throw fileError;
  await deleteCovers(songs);
  const { data, error } = await serverClient().from("songs").delete().in("id", songIds).select("cover_picture");
  if (error) throw error;
  // Another tab can have changed a cover since the songs were read.
  const removed = new Set(songs.map((song) => song.cover_picture));
  await deleteCovers((data as CoverFile[]).filter((song) => !removed.has(song.cover_picture)));
}

export async function deleteSong(songId: string): Promise<void> {
  const { data, error } = await serverClient().from("songs").select("id, cover_picture").eq("id", songId);
  if (error) throw error;
  await deleteSongs(data);
}

/** Also those that wait for their file or were taken down. */
export async function deleteSongsOf(accountId: string): Promise<void> {
  for (;;) {
    const { data, error } = await serverClient().from("songs").select("id, cover_picture").eq("account_id", accountId).limit(100);
    if (error) throw error;
    if (data.length === 0) return;
    await deleteSongs(data);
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
