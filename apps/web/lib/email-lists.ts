import "server-only";
import { z } from "zod";

import type { Computer } from "./computers";
import { serverClient } from "./supabase/clients";

/**
 * Separate lists, because people asked for different things. Those on the waitlist only want to hear
 * when Composer opens, and those on the credits list when they can get more. Don't send them other news.
 */
export type EmailList = "waitlist" | "updates" | "credits";

const TABLES = { waitlist: "waitlist", updates: "updates_list", credits: "credits_list" } as const;

const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

/** The address as we store it, or null if it isn't one. */
export function parseEmail(value: unknown): string | null {
  return emailSchema.safeParse(value).data ?? null;
}

/** Someone who is already on the list stays on it, with their first date. */
export async function addToList(list: EmailList, email: string): Promise<void> {
  const { error } = await serverClient()
    .from(TABLES[list])
    .upsert({ email }, { onConflict: "email", ignoreDuplicates: true });
  if (error) throw error;
}

/** Joining again changes the computer, and keeps the first date. */
export async function addToUpdates(email: string, computer: Computer | undefined): Promise<void> {
  if (!computer) return addToList("updates", email);
  const { error } = await serverClient()
    .from(TABLES.updates)
    .upsert({ email, computer }, { onConflict: "email" });
  if (error) throw error;
}
