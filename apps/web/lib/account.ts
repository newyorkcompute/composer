import "server-only";
import { createClient } from "@supabase/supabase-js";
import { connection } from "next/server";
import { cache } from "react";

import { personClient } from "./supabase/clients";
import { requireSupabaseSettings, supabaseSettings } from "./supabase/settings";

export type Account = { id: string; email: string; /** From Google. */ picture?: string };

type Claims = { sub: string; email?: string; user_metadata?: { avatar_url?: unknown } };

/** People can change what is in `user_metadata`, so only an address at Google counts. */
function pictureIn({ user_metadata }: Claims): string | undefined {
  const url = user_metadata?.avatar_url;
  return typeof url === "string" && url.startsWith("https://lh3.googleusercontent.com/") ? url : undefined;
}

const toAccount = (claims: Claims | undefined): Account | null =>
  claims?.email ? { id: claims.sub, email: claims.email, picture: pictureIn(claims) } : null;

/** Who is signed in on the website, or null. For pages and server actions. */
export const currentAccount = cache(async (): Promise<Account | null> => {
  // Otherwise a build without settings would keep "nobody is signed in" as the finished page.
  await connection();
  if (!supabaseSettings()) return null;
  const { data } = await (await personClient()).auth.getClaims();
  return toAccount(data?.claims);
});

/** What the desktop app's token says, once its signature was checked. Undefined without a good token. */
export async function claimsOfToken(request: Request) {
  const token = /^Bearer (.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token || !supabaseSettings()) return undefined;
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = requireSupabaseSettings();
  const client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data } = await client.auth.getClaims(token).catch(() => ({ data: null }));
  return data?.claims;
}

/** Who sent a request to an API route, or null: the desktop app sends a token, the website a cookie. */
export async function accountOfRequest(request: Request): Promise<Account | null> {
  if (!request.headers.has("authorization")) return currentAccount();
  return toAccount(await claimsOfToken(request));
}
