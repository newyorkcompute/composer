import "server-only";
import { cacheLife } from "next/cache";
import { z } from "zod";

import { supabaseSettings } from "./supabase/settings";

const authSettingsSchema = z.object({ disable_signup: z.boolean() });

/**
 * Whether new people can make an account. "Allow new users to sign up" in Supabase decides it, and
 * Supabase itself then refuses them. People who have an account can always sign in.
 */
export async function canSignUp(): Promise<boolean> {
  "use cache";
  cacheLife("minutes");
  try {
    const settings = supabaseSettings();
    if (!settings) return true;
    const response = await fetch(new URL("/auth/v1/settings", settings.SUPABASE_URL), {
      headers: { apikey: settings.SUPABASE_PUBLISHABLE_KEY },
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) throw new Error(`Supabase answered ${response.status}`);
    return !authSettingsSchema.parse(await response.json()).disable_signup;
  } catch (error) {
    // Only what the pages say depends on this, so a short failure shouldn't take the download away.
    console.error("Asking Supabase whether people can sign up failed", error);
    return true;
  }
}
