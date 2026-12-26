"use server";

import { personClient } from "@/lib/supabase/clients";

export type ConsentState = { link?: string; problem?: string };

/** Lets the desktop app act as the person signed in here. Supabase checks who that is. */
export async function approve(_state: ConsentState, form: FormData): Promise<ConsentState> {
  const id = String(form.get("authorization_id") ?? "");
  const { oauth } = (await personClient()).auth;
  const { data, error } = await oauth.approveAuthorization(id, { skipBrowserRedirect: true });
  if (error) {
    console.error("Desktop sign-in failed", error.code, error.message);
    return { problem: "This sign-in has run out. Go back to Composer and press Sign in again." };
  }
  return { link: data.redirect_url };
}
