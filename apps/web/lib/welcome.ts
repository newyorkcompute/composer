import "server-only";
import { isDisposableEmail } from "disposable-email-domains-js";
import { headers } from "next/headers";

import type { Account } from "./account";
import { networkOf } from "./network";
import { TRIAL_CREDITS } from "./stripe/catalog";
import { callDatabase, serverClient } from "./supabase/clients";

/**
 * For everyone who has just signed in, by code or with Google, so the address is really theirs.
 * Only the first time changes anything. Returns whether this was it.
 */
export async function welcome({ id, email }: Account): Promise<boolean> {
  // The sign-in page says that continuing confirms being 18 or older, so they have said it.
  const { data, error } = await serverClient()
    .from("accounts")
    .update({ adult_confirmed_at: new Date().toISOString() })
    .eq("id", id)
    .is("adult_confirmed_at", null)
    .select("id");
  if (error) throw error;

  // Anyone can make throwaway addresses without end. They can sign in and pay, but get nothing free.
  if (!isDisposableEmail(email)) {
    await callDatabase("claim_trial_credits", {
      p_account: id,
      p_credits: TRIAL_CREDITS,
      p_network: networkOf(await headers()),
    });
  }
  return data.length > 0;
}
