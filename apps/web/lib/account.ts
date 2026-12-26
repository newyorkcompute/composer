import "server-only";
import { createClient } from "@supabase/supabase-js";
import { connection } from "next/server";
import { cache } from "react";

import { personClient } from "./supabase/clients";
import { requireSupabaseSettings, supabaseSettings } from "./supabase/settings";

export type Account = { id: string; email: string };

type Claims = { sub: string; email?: string };

const toAccount = (claims: Claims | undefined): Account | null =>
  claims?.email ? { id: claims.sub, email: claims.email } : null;

/** Who is signed in on the website, or null. For pages and server actions. */
export const currentAccount = cache(async (): Promise<Account | null> => {
  // Otherwise a build without settings would keep "nobody is signed in" as the finished page.
  await connection();
  if (!supabaseSettings()) return null;
  const { data } = await (await personClient()).auth.getClaims();
  return toAccount(data?.claims);
});

/** Who sent a request to an API route, or null: the desktop app sends a token, the website a cookie. */
export async function accountOfRequest(request: Request): Promise<Account | null> {
  const authorization = request.headers.get("authorization");
  if (!authorization) return currentAccount();

  const token = /^Bearer (.+)$/i.exec(authorization)?.[1];
  if (!token || !supabaseSettings()) return null;
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = requireSupabaseSettings();
  const client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data } = await client.auth.getClaims(token).catch(() => ({ data: null }));
  return toAccount(data?.claims);
}
