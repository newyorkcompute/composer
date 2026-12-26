"use server";

import { redirect } from "next/navigation";

import { personClient } from "@/lib/supabase/clients";

/** Signs out this browser only. Composer on the Mac stays signed in. */
export async function signOut() {
  await (await personClient()).auth.signOut({ scope: "local" });
  redirect("/");
}
