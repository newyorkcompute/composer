"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { profileNameSchema } from "@composer/cloud/songs-contract";

import { currentAccount } from "@/lib/account";
import { signInPath } from "@/lib/next-path";
import { NOT_FOUND_TAG } from "@/lib/songs/account-tag";
import { personPath } from "@/lib/songs/handles";
import { ensureProfile } from "@/lib/songs/profiles";
import { songsAreOn } from "@/lib/songs/settings";

/** Opens their new page, or the one they have already. Returns what went wrong, if something did. */
export async function createProfile(_: string | undefined, form: FormData): Promise<string | undefined> {
  if (!songsAreOn()) throw new Error("Profiles are off");
  const account = (await currentAccount()) ?? redirect(signInPath("/profile"));
  const name = profileNameSchema.safeParse(form.get("name"));
  if (!name.success) return "Your name needs 1 to 60 characters.";
  const { handle } = await ensureProfile(account.id, name.data);
  updateTag(NOT_FOUND_TAG);
  redirect(personPath(handle));
}
