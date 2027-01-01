"use server";

import { updateTag } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { SONG_COVERS } from "@composer/cloud/song-covers";
import { profileNameSchema } from "@composer/cloud/songs-contract";
import { z } from "zod";

import { currentAccount } from "@/lib/account";
import { isBot, NOT_A_PERSON } from "@/lib/bot-check";
import { emailOwner } from "@/lib/email-owner";
import { networkOf } from "@/lib/network";
import { signInPath } from "@/lib/next-path";
import { accountTag, NOT_FOUND_TAG } from "@/lib/songs/account-tag";
import { addComment, deleteComment, isPosted, postComment } from "@/lib/songs/comments";
import { personPath } from "@/lib/songs/handles";
import { PictureProblem } from "@/lib/songs/pictures";
import { ensureProfile, profileOf } from "@/lib/songs/profiles";
import { readReport, type ReportState } from "@/lib/songs/read-report";
import { REPORT_REASONS } from "@/lib/songs/report-reasons";
import { songsAreOn } from "@/lib/songs/settings";
import { changeCover, deleteSong, setLike, songById, type Song } from "@/lib/songs/songs";
import { callDatabase } from "@/lib/supabase/clients";

/** Anyone can call an action with anything, so each one looks up the song and the account again. */
async function openSong(songId: string): Promise<Song> {
  const song = songsAreOn() ? await songById(songId) : null;
  if (!song) throw new Error("There is no such song");
  return song;
}

async function signedIn(songId: string) {
  const [song, account] = await Promise.all([openSong(songId), currentAccount()]);
  if (!account) redirect(signInPath(`/songs/${song.id}`));
  return { song, account };
}

export async function likeSong(songId: string, isLiked: boolean) {
  const { song, account } = await signedIn(songId);
  await setLike(account.id, song.id, isLiked === true);
  updateTag(accountTag(song.account_id));
}

export type CommentState = { status: "idle" | "posted" | "waiting" } | { status: "error"; message: string };

const commentSchema = z.object({
  text: z.string().trim().min(1).max(500),
  seconds: z.coerce.number().min(0),
});

export async function writeComment(songId: string, _: CommentState, form: FormData): Promise<CommentState> {
  const { song, account } = await signedIn(songId);
  const problem = (message: string): CommentState => ({ status: "error", message });

  const comment = commentSchema.safeParse({ text: form.get("text"), seconds: form.get("seconds") });
  if (!comment.success) return problem("Write a comment of up to 500 characters.");
  if (!(await profileOf(account.id))) {
    const name = profileNameSchema.safeParse(form.get("name"));
    if (!name.success) return problem("Add the name that others will see, up to 60 characters.");
    await ensureProfile(account.id, name.data);
    updateTag(NOT_FOUND_TAG);
  }
  if (await isBot()) return problem(NOT_A_PERSON);
  const status = await addComment(account.id, song, comment.data);
  if (!status) return problem("You’ve written a lot of comments. Try again in a few minutes.");
  updateTag(accountTag(song.account_id));
  return { status };
}

/** The song's owner lets a comment through that was waiting. */
export async function allowComment(songId: string, commentId: string) {
  const { song, account } = await signedIn(songId);
  if (account.id !== song.account_id) throw new Error("Only the song’s owner can post a waiting comment");
  await postComment(song.id, z.uuid().parse(commentId));
  updateTag(accountTag(song.account_id));
}

export async function removeComment(songId: string, commentId: string) {
  const { song, account } = await signedIn(songId);
  await deleteComment(account.id, song, z.uuid().parse(commentId));
  updateTag(accountTag(song.account_id));
}

/** Works without an account, as the law on intimate pictures and recordings asks. */
export async function report(songId: string, _: ReportState, form: FormData): Promise<ReportState> {
  const [song, sent] = await Promise.all([openSong(songId), readReport(form, REPORT_REASONS)]);
  if ("problem" in sent) return { status: "error", message: sent.problem };
  const { reason, details, email } = sent;
  const comment = form.get("comment") || null;
  if (comment !== null && !(z.uuid().safeParse(comment).success && (await isPosted(song.id, String(comment))))) {
    return { status: "error", message: "That comment is gone." };
  }
  const isSaved = await callDatabase("report_song", {
    p_song: song.id,
    p_comment: comment,
    p_reason: reason,
    p_details: details,
    p_email: email,
    p_network: networkOf(await headers()),
  });
  if (!isSaved) return { status: "error", message: "You’ve sent a lot of reports today. Try again tomorrow." };
  await emailOwner(
    `A ${comment ? "comment" : "song"} on Composer was reported`,
    [
      `Reason: ${REPORT_REASONS[reason]}`,
      `Song: ${song.id}`,
      comment && `Comment: ${comment}`,
      "",
      "The details are in the song_reports table. To take the song down, set hidden_at on its row in songs.",
    ]
      .filter((line) => line !== null)
      .join("\n"),
  );
  return { status: "sent" };
}

export type CoverState = { status: "idle" | "saved" } | { status: "error"; message: string };

const coverSchema = z.union([z.instanceof(File).refine(({ size }) => size > 0), z.enum(SONG_COVERS)]);

/** The form's `cover` is the name of one of ours, or a picture. */
export async function saveCover(songId: string, _: CoverState, form: FormData): Promise<CoverState> {
  const { song, account } = await signedIn(songId);
  if (account.id !== song.account_id) throw new Error("Only the song’s owner can change its cover");
  const cover = coverSchema.safeParse(form.get("cover"));
  if (!cover.success) return { status: "error", message: "That didn’t work. Reload the page and try again." };
  try {
    await changeCover(account.id, song.id, cover.data);
  } catch (error) {
    if (error instanceof PictureProblem) return { status: "error", message: error.message };
    throw error;
  } finally {
    // Also after an error, which can come from deleting the old picture, once the new one is saved.
    updateTag(accountTag(song.account_id));
  }
  return { status: "saved" };
}

export async function removeSong(songId: string) {
  const { song, account } = await signedIn(songId);
  if (account.id !== song.account_id) throw new Error("Only the song’s owner can delete it");
  await deleteSong(song.id);
  updateTag(accountTag(song.account_id));
  redirect(personPath(song.profiles.handle));
}
