import { claimsOfToken } from "@/lib/account";
import { callDatabase } from "@/lib/supabase/clients";

/**
 * Ends the desktop app's session, so that a copy of its sign-in is no use after signing out. Other
 * computers and the website stay signed in. Supabase has no address where an app can do this itself.
 */
export async function POST(request: Request) {
  const claims = await claimsOfToken(request);
  if (!claims) return new Response("Not signed in", { status: 401 });
  await callDatabase("end_session", { p_account: claims.sub, p_session: claims.session_id });
  return new Response(null, { status: 204 });
}
