import "server-only";

import { serverClient } from "./supabase/clients";

/**
 * Notes when someone first said that they are 18 or older. Codes and trips to Google
 * only start with that box checked, so whoever comes back from one has said it.
 */
export async function confirmAdult(accountId: string) {
  const { error } = await serverClient()
    .from("accounts")
    .update({ adult_confirmed_at: new Date().toISOString() })
    .eq("id", accountId)
    .is("adult_confirmed_at", null);
  if (error) throw error;
}
