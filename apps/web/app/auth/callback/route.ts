import { NextResponse } from "next/server";

import { count } from "@/lib/analytics";
import { safeNextPath, signInPath } from "@/lib/next-path";
import { signInAuth } from "@/lib/supabase/clients";
import { welcome } from "@/lib/welcome";

/** Where Google sends people back to. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  if (code) {
    const { data, error } = await (await signInAuth()).exchangeCodeForSession(code);
    if (!error) {
      const isNew = await welcome({ id: data.user.id, email: data.user.email ?? "" });
      await count("signed in", { method: "google", first_time: isNew });
      return NextResponse.redirect(new URL(safeNextPath(url.searchParams.get("next")), url));
    }
    console.error("Google sign-in failed", error.code, error.message);
  }
  // Supabase says this to new people while it lets nobody new in.
  const isClosed = url.searchParams.get("error_code") === "signup_disabled";
  const signIn = new URL(signInPath(safeNextPath(url.searchParams.get("next"))), url);
  signIn.searchParams.set("failed", isClosed ? "closed" : "google");
  return NextResponse.redirect(signIn);
}
