"use server";

import type { AuthError } from "@supabase/supabase-js";
import type { Route } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { count } from "@/lib/analytics";
import { isBot } from "@/lib/bot-check";
import { safeNextPath } from "@/lib/next-path";
import { CHATGPT_PROVIDER, offersChatGpt } from "@/lib/sign-in-ways";
import { signInAuth } from "@/lib/supabase/clients";
import { supabaseSettings } from "@/lib/supabase/settings";
import { welcome } from "@/lib/welcome";

type Field = "adult" | "email" | "code" | "form";

export type SignInState = {
  /** Set once a code is on its way there. */
  sentTo?: string;
  /** Put back after a problem, since React clears a form after each try. */
  typed?: { adult: boolean; email: string };
  problem?: { field: Field; message: string };
};

function describe(error: AuthError): string {
  switch (error.code) {
    case "otp_expired":
      return "That code is wrong or has run out. Check it, or ask for a new one.";
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return "That was a lot of tries. Wait a minute, then try again.";
    // Without our own mail server, Supabase only writes to its own team.
    case "email_address_not_authorized":
      return "We can't email codes yet. Continue with Google instead.";
    case "signup_disabled":
    case "otp_disabled":
      return "This address has no account, and we aren't taking new ones right now.";
    case "email_address_invalid":
    case "validation_failed":
      return "Check the email address.";
    default:
      console.error("Sign-in failed", error.code, error.message);
      return "Sign-in didn't work. Try again in a moment.";
  }
}

/** Where to go afterwards. A form sent before the page's code ran has no `next` yet, but its address does. */
async function nextPath(form: FormData): Promise<string> {
  const field = form.get("next");
  if (field !== null) return safeNextPath(field);
  const page = URL.parse((await headers()).get("referer") ?? "");
  return safeNextPath(page?.searchParams.get("next"));
}

/** Sends a code by email, or goes to Google or ChatGPT. All need the age box first. */
// Nobody is signed in yet, so there is nobody to check. Supabase limits how often this can be used.
// react-doctor-disable-next-line react-doctor/server-auth-actions
export async function startSignIn(_state: SignInState, form: FormData): Promise<SignInState> {
  const typed = { adult: form.get("adult") === "on", email: String(form.get("email") ?? "").trim() };
  const problem = (field: Field, message: string) => ({ typed, problem: { field, message } });

  if (!supabaseSettings()) return problem("form", "Sign-in isn't set up on this server.");
  if (!typed.adult) {
    return problem("adult", "Check this box to continue. Composer is for adults only.");
  }

  if (await isBot()) {
    return problem("form", "We couldn't tell that you're a person. Reload the page and try again.");
  }

  const auth = await signInAuth();
  const method = form.get("method");
  if (method === "google" || (method === "chatgpt" && offersChatGpt())) {
    const callback = new URL("/auth/callback", (await headers()).get("origin") ?? undefined);
    callback.searchParams.set("next", await nextPath(form));
    if (method === "chatgpt") callback.searchParams.set("with", method);
    const { data, error } = await auth.signInWithOAuth({
      provider: method === "chatgpt" ? CHATGPT_PROVIDER : "google",
      options: { redirectTo: callback.href },
    });
    if (error) return problem("form", describe(error));
    redirect(data.url as Route);
  }

  const email = z.email().safeParse(typed.email);
  if (!email.success) return problem("email", "Enter your email address.");
  const { error } = await auth.signInWithOtp({ email: email.data });
  if (error) return problem("email", describe(error));
  return { sentTo: email.data };
}

export async function finishSignIn(state: SignInState, form: FormData): Promise<SignInState> {
  const email = String(form.get("email") ?? "");
  const token = String(form.get("code") ?? "").replace(/\s/g, "");
  // The length is a setting in Supabase.
  if (!/^\d{6,10}$/.test(token)) {
    return { ...state, problem: { field: "code", message: "Enter the numbers from the email." } };
  }
  const { data, error } = await (await signInAuth()).verifyOtp({ email, token, type: "email" });
  if (error) return { ...state, problem: { field: "code", message: describe(error) } };
  if (data.user) {
    const isNew = await welcome({ id: data.user.id, email });
    await count("signed in", { method: "email", first_time: isNew });
  }
  redirect((await nextPath(form)) as Route);
}
