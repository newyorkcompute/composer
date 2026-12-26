import "server-only";
import { z } from "zod";

// The names that Vercel's Supabase integration sets.
const settingsSchema = z.object({
  SUPABASE_URL: z.url(),
  /** Acts as a visitor, or as whoever is signed in. */
  SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
  /** Can read and change everything, so it never leaves the server. */
  SUPABASE_SECRET_KEY: z.string().min(1),
});

/** Null where nobody has set up accounts, such as in a fresh copy of the repository. */
export function supabaseSettings() {
  return process.env.SUPABASE_URL ? settingsSchema.parse(process.env) : null;
}

export function requireSupabaseSettings() {
  const settings = supabaseSettings();
  if (!settings) throw new Error("Accounts need SUPABASE_URL. apps/web/README.md says how to set them up.");
  return settings;
}
