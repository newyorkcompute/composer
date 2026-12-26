import { NextResponse } from "next/server";

import { confirmAdult } from "@/lib/confirm-adult";
import { safeNextPath } from "@/lib/next-path";
import { signInAuth } from "@/lib/supabase/clients";

/** Where Google sends people back to. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  if (code) {
    const { data, error } = await (await signInAuth()).exchangeCodeForSession(code);
    if (!error) {
      await confirmAdult(data.user.id);
      return NextResponse.redirect(new URL(safeNextPath(url.searchParams.get("next")), url));
    }
    console.error("Google sign-in failed", error.code, error.message);
  }
  return NextResponse.redirect(new URL("/sign-in?failed=google", url));
}
