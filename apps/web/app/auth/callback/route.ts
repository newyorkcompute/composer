import { NextResponse } from "next/server";

import { count } from "@/lib/analytics";
import { safeNextPath, signInPath } from "@/lib/next-path";
import { signInAuth } from "@/lib/supabase/clients";
import { welcome } from "@/lib/welcome";

/** What Supabase calls the problems that people can do something about. */
const REASONS: Partial<Record<string, string>> = {
  // It lets nobody new in.
  signup_disabled: "closed",
  // Otherwise anyone could open the account of an address that isn't theirs.
  provider_email_needs_verification: "unverified",
};

/** Where Google and ChatGPT send people back to. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const method = url.searchParams.get("with") === "chatgpt" ? "chatgpt" : "google";
  if (code) {
    const { data, error } = await (await signInAuth()).exchangeCodeForSession(code);
    if (!error) {
      const isNew = await welcome({ id: data.user.id, email: data.user.email ?? "" });
      await count("signed in", { method, first_time: isNew });
      return NextResponse.redirect(new URL(safeNextPath(url.searchParams.get("next")), url));
    }
    console.error(`Sign-in with ${method} failed`, error.code, error.message);
  }
  const signIn = new URL(signInPath(safeNextPath(url.searchParams.get("next"))), url);
  signIn.searchParams.set("failed", REASONS[url.searchParams.get("error_code") ?? ""] ?? "yes");
  signIn.searchParams.set("with", method);
  return NextResponse.redirect(signIn);
}
