"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { profileNameSchema } from "@composer/cloud/songs-contract";

import { currentAccount } from "@/lib/account";
import { signInPath } from "@/lib/next-path";
import { accountTag, NOT_FOUND_TAG } from "@/lib/songs/account-tag";
import { googlePicture } from "@/lib/songs/google-picture";
import { personPath } from "@/lib/songs/handles";
import { PictureProblem } from "@/lib/songs/pictures";
import { PICTURE_MISSING } from "@/lib/songs/profile-settings";
import { addPicture, ensureProfile, newPictureSchema, profileOf } from "@/lib/songs/profiles";
import { songsAreOn } from "@/lib/songs/settings";

/**
 * Opens their new page, or the one they have already, which keeps its picture or stays without. Returns what went
 * wrong, if something did. A picture that can't be used stops nothing, because it is checked after the page is made.
 */
export async function createProfile(_: string | undefined, form: FormData): Promise<string | undefined> {
  if (!songsAreOn()) throw new Error("Profiles are off");
  const account = (await currentAccount()) ?? redirect(signInPath("/profile"));
  const existing = await profileOf(account.id);
  if (existing) redirect(personPath(existing.handle));
  const name = profileNameSchema.safeParse(form.get("name"));
  if (!name.success) return "Your name needs 1 to 60 characters.";
  const choice = newPictureSchema.safeParse(Object.fromEntries(form));
  if (!choice.success) return "That didn’t work. Reload the page and try again.";

  let page = personPath((await ensureProfile(account.id, name.data)).handle);
  updateTag(NOT_FOUND_TAG);
  try {
    const picture = choice.data.usesGooglePicture ? await googlePicture(account) : choice.data.picture;
    if (picture) await addPicture(account.id, picture);
  } catch (error) {
    if (!(error instanceof PictureProblem)) console.error("A new profile's picture could not be saved:", error);
    page = `${page}?${PICTURE_MISSING}`;
  }
  // Someone may have opened the page before its picture was there.
  updateTag(accountTag(account.id));
  redirect(page);
}
