"use server";

import { refresh } from "next/cache";

import { currentAccount } from "@/lib/account";
import { changeProfile, profileChangesSchema } from "@/lib/songs/profiles";
import { songsAreOn } from "@/lib/songs/settings";

export type ProfileState = { status: "idle" | "saved" } | { status: "error"; message: string };

export async function saveProfile(_: ProfileState, form: FormData): Promise<ProfileState> {
  const account = songsAreOn() ? await currentAccount() : null;
  if (!account) return { status: "error", message: "You’re signed out. Sign in and try again." };
  const changes = profileChangesSchema.safeParse({ name: form.get("name"), bio: form.get("bio") ?? "" });
  if (!changes.success) {
    return { status: "error", message: "Your name can have up to 60 characters, and the text about you up to 300." };
  }
  await changeProfile(account.id, changes.data);
  refresh();
  return { status: "saved" };
}
