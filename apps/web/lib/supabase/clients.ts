import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";

import { requireSupabaseSettings } from "./settings";

async function clientWithCookies(key: string, requestHeaders?: Record<string, string>) {
  const store = await cookies();
  return createServerClient(requireSupabaseSettings().SUPABASE_URL, key, {
    global: { headers: requestHeaders },
    cookies: {
      getAll: () => store.getAll(),
      setAll(changed) {
        try {
          for (const { name, value, options } of changed) store.set(name, value, options);
        } catch {
          // A page can't set cookies while it renders. proxy.ts already renewed the session.
        }
      },
    },
  });
}

/** Reads the database as whoever is signed in, so they only see their own rows. */
export function personClient() {
  return clientWithCookies(requireSupabaseSettings().SUPABASE_PUBLISHABLE_KEY);
}

/**
 * For signing in only, never for reading tables: until someone is signed in, it has the server's rights.
 * Supabase limits sign-ins per network address, and only trusts the address we pass on with the secret key.
 */
export async function signInAuth() {
  const address = (await headers()).get("x-real-ip");
  const client = await clientWithCookies(
    requireSupabaseSettings().SUPABASE_SECRET_KEY,
    address ? { "Sb-Forwarded-For": address } : undefined,
  );
  return client.auth;
}

/** Has the server's rights: it can read and change everyone's rows. */
export function serverClient() {
  const settings = requireSupabaseSettings();
  return createClient(settings.SUPABASE_URL, settings.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Calls one of the functions in packages/database that only the server may use. */
export async function callDatabase(name: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await serverClient().rpc(name, args);
  if (error) throw error;
  return data;
}
