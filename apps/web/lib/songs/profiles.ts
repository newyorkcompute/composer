import "server-only";
import { randomInt } from "node:crypto";
import { profileNameSchema } from "@composer/cloud/songs-contract";
import { z } from "zod";

import { serverClient } from "../supabase/clients";

export const profileSchema = z.object({ handle: z.string(), name: z.string(), bio: z.string() });
export type Profile = z.infer<typeof profileSchema>;

const PROFILE_COLUMNS = "handle, name, bio";
/** What Postgres answers when a handle is taken, or the account has a profile already. */
const ALREADY_THERE = "23505";

export async function profileOf(accountId: string): Promise<Profile | null> {
  const { data, error } = await serverClient()
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("account_id", accountId)
    .maybeSingle();
  if (error) throw error;
  return data && profileSchema.parse(data);
}

/** "Zoë & the Keys" becomes "zoe-the-keys". Names in other scripts have nothing left, and become "artist". */
export function handleFrom(name: string): string {
  const letters = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  const handle = letters.replace(/[^a-z0-9]+/g, "-").slice(0, 24).replace(/^-|-$/g, "");
  return handle || "artist";
}

/** Their profile, made from `name` if they have none yet. */
export async function ensureProfile(accountId: string, name: string): Promise<Profile> {
  const wanted = handleFrom(name);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const existing = await profileOf(accountId);
    if (existing) return existing;
    const handle = attempt === 0 ? wanted : `${wanted}-${randomInt(1000, 10_000)}`;
    const { error } = await serverClient().from("profiles").insert({ account_id: accountId, handle, name });
    if (!error) return { handle, name, bio: "" };
    if (error.code !== ALREADY_THERE) throw error;
  }
  throw new Error("No free handle was found");
}

export const profileChangesSchema = z.object({ name: profileNameSchema, bio: z.string().trim().max(300) });

export async function changeProfile(accountId: string, changes: z.infer<typeof profileChangesSchema>) {
  const { error } = await serverClient().from("profiles").update(changes).eq("account_id", accountId);
  if (error) throw error;
}
