import "server-only";
import { z } from "zod";

import { serverClient } from "./supabase/clients";

const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

/** The address as we store it, or null if it isn't one. */
export function parseEmail(value: unknown): string | null {
  return emailSchema.safeParse(value).data ?? null;
}

/** Someone who is already on the waitlist stays on it, with their first date. */
export async function addToWaitlist(email: string): Promise<void> {
  const { error } = await serverClient()
    .from("waitlist")
    .upsert({ email }, { onConflict: "email", ignoreDuplicates: true });
  if (error) throw error;
}
