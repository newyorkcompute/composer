"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { profileNameSchema } from "@composer/cloud/songs-contract";
import { z } from "zod";

import { currentAccount } from "@/lib/account";
import { isBot } from "@/lib/bot-check";
import { emailOwner } from "@/lib/email-owner";
import { parseEmail } from "@/lib/email-lists";
import { networkOf } from "@/lib/network";
import { signInPath } from "@/lib/next-path";
import { addComment, commentsOn, deleteComment, postComment } from "@/lib/songs/comments";
import { ensureProfile, profileOf } from "@/lib/songs/profiles";
import { isReportReason, REPORT_REASONS } from "@/lib/songs/report-reasons";
import { songsAreOn } from "@/lib/songs/settings";
import { deleteSong, setLike, songById, type Song } from "@/lib/songs/songs";
import { callDatabase } from "@/lib/supabase/clients";

const NOT_A_PERSON = "We couldn’t tell that you’re a person. Reload the page and try again.";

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
  refresh();
}

export type CommentState = { status: "idle" | "posted" | "waiting" } | { status: "error"; message: string; text: string };

const commentSchema = z.object({
  text: z.string().trim().min(1).max(500),
  seconds: z.coerce.number().min(0),
});

export async function writeComment(songId: string, _: CommentState, form: FormData): Promise<CommentState> {
  const { song, account } = await signedIn(songId);
  const typed = String(form.get("text") ?? "");
  const problem = (message: string): CommentState => ({ status: "error", message, text: typed });

  const comment = commentSchema.safeParse({ text: typed, seconds: form.get("seconds") });
  if (!comment.success) return problem("Write a comment of up to 500 characters.");
  if (!(await profileOf(account.id))) {
    const name = profileNameSchema.safeParse(form.get("name"));
    if (!name.success) return problem("Add the name that others will see, up to 60 characters.");
    await ensureProfile(account.id, name.data);
  }
  if (await isBot()) return problem(NOT_A_PERSON);
  const status = await addComment(account.id, song, comment.data);
  if (!status) return problem("You’ve written a lot of comments. Try again in a few minutes.");
  refresh();
  return { status };
}

/** The song's owner lets a comment through that was waiting. */
export async function allowComment(songId: string, commentId: string) {
  const { song, account } = await signedIn(songId);
  if (account.id !== song.account_id) throw new Error("Only the song’s owner can post a waiting comment");
  await postComment(song.id, z.uuid().parse(commentId));
  refresh();
}

export async function removeComment(songId: string, commentId: string) {
  const { song, account } = await signedIn(songId);
  await deleteComment(account.id, song, z.uuid().parse(commentId));
  refresh();
}

export type ReportState = { status: "idle" | "sent" } | { status: "error"; message: string };

const reportSchema = z.object({
  reason: z.string().refine(isReportReason),
  details: z.string().trim().max(2000),
  comment: z.uuid().nullable(),
});

/** Works without an account, as the law on intimate pictures and recordings asks. */
export async function report(songId: string, _: ReportState, form: FormData): Promise<ReportState> {
  const song = await openSong(songId);
  const sent = reportSchema.safeParse({
    reason: form.get("reason"),
    details: form.get("details") ?? "",
    comment: form.get("comment") || null,
  });
  if (!sent.success) return { status: "error", message: "Pick a reason, and keep the details under 2,000 characters." };
  const typedEmail = String(form.get("email") ?? "");
  const email = parseEmail(typedEmail);
  if (typedEmail && !email) return { status: "error", message: "Check your email address. It should look like you@example.com." };
  if (await isBot()) return { status: "error", message: NOT_A_PERSON };

  const { reason, details, comment } = sent.data;
  if (comment && !(await commentsOn(song, undefined)).some(({ id }) => id === comment)) {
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

export async function removeSong(songId: string) {
  const { song, account } = await signedIn(songId);
  if (account.id !== song.account_id) throw new Error("Only the song’s owner can delete it");
  await deleteSong(account.id, song.id);
  redirect(`/people/${song.profiles.handle}`);
}
