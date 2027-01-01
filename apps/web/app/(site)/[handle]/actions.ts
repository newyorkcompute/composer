"use server";

import { updateTag } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { currentAccount } from "@/lib/account";
import { emailOwner } from "@/lib/email-owner";
import { networkOf } from "@/lib/network";
import { signInPath } from "@/lib/next-path";
import { accountTag } from "@/lib/songs/account-tag";
import { peopleAround, setFollow, type FollowCounts, type ListedPerson } from "@/lib/songs/follows";
import { googlePicture } from "@/lib/songs/google-picture";
import { personPath } from "@/lib/songs/handles";
import { PictureProblem } from "@/lib/songs/pictures";
import { PROFILE_REPORT_REASONS } from "@/lib/songs/profile-settings";
import { changeProfile, profileAt, profileChangesSchema, type Profile } from "@/lib/songs/profiles";
import { readReport, type ReportState } from "@/lib/songs/read-report";
import { songsAreOn } from "@/lib/songs/settings";
import { callDatabase } from "@/lib/supabase/clients";

/** Anyone can call an action with anything, so each one looks up the person again. */
async function openProfile(handle: string): Promise<Profile> {
  const profile = songsAreOn() && typeof handle === "string" ? await profileAt(handle) : null;
  if (!profile) throw new Error("There is no such person");
  return profile;
}

export type ProfileState = { status: "idle" | "saved" } | { status: "error"; message: string };

const FIELD_PROBLEMS: Record<string, string> = {
  name: "Your name needs 1 to 60 characters.",
  city: "The city can have up to 60 characters.",
  bio: "The text about you can have up to 300 characters.",
  links: "Check your links: up to 5, such as instagram.com/you.",
};

export async function saveProfile(_: ProfileState, form: FormData): Promise<ProfileState> {
  const problem = (message: string): ProfileState => ({ status: "error", message });
  const account = songsAreOn() ? await currentAccount() : null;
  if (!account) return problem("You’re signed out. Sign in and try again.");
  const changes = profileChangesSchema.safeParse(Object.fromEntries(form));
  if (!changes.success) {
    return problem(FIELD_PROBLEMS[String(changes.error.issues[0].path[0])] ?? "That didn’t work. Reload the page and try again.");
  }
  try {
    const { usesGooglePicture, ...rest } = changes.data;
    await changeProfile(account.id, usesGooglePicture ? { ...rest, picture: await googlePicture(account) } : rest);
  } catch (error) {
    if (error instanceof PictureProblem) return problem(error.message);
    throw error;
  } finally {
    // Also after an error, which can come from deleting the old picture, once the rest is saved.
    updateTag(accountTag(account.id));
  }
  return { status: "saved" };
}

/** Returns what went wrong, if something did. */
export async function followPerson(handle: string, isFollowed: boolean): Promise<string | undefined> {
  const [profile, account] = await Promise.all([openProfile(handle), currentAccount()]);
  if (!account) redirect(signInPath(personPath(profile.handle)));
  if (account.id === profile.accountId) return;
  if (!(await setFollow(account.id, profile.accountId, isFollowed === true))) {
    return "You follow as many people as you can. Stop following someone first.";
  }
  // Both pages count it.
  updateTag(accountTag(profile.accountId));
  updateTag(accountTag(account.id));
}

export async function listPeople(handle: string, which: keyof FollowCounts): Promise<ListedPerson[]> {
  const [profile, account] = await Promise.all([openProfile(handle), currentAccount()]);
  return peopleAround(profile.accountId, which === "followers" ? "followers" : "following", account?.id);
}

/** Works without an account, as the law on intimate pictures asks. */
export async function reportProfile(handle: string, _: ReportState, form: FormData): Promise<ReportState> {
  const [profile, sent] = await Promise.all([openProfile(handle), readReport(form, PROFILE_REPORT_REASONS)]);
  if ("problem" in sent) return { status: "error", message: sent.problem };
  const { reason, details, email } = sent;
  const isSaved = await callDatabase("report_profile", {
    p_account: profile.accountId,
    p_reason: reason,
    p_details: details,
    p_email: email,
    p_network: networkOf(await headers()),
  });
  if (!isSaved) return { status: "error", message: "You’ve sent a lot of reports today. Try again tomorrow." };
  await emailOwner(
    "A profile on Composer was reported",
    [
      `Reason: ${PROFILE_REPORT_REASONS[reason]}`,
      `Profile: ${profile.handle}`,
      "",
      "The details are in the profile_reports table. The website's README says how to take a picture down.",
    ].join("\n"),
  );
  return { status: "sent" };
}
