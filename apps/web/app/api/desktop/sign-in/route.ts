import { connection } from "next/server";

import { offersChatGpt } from "@/lib/sign-in-ways";
import { supabaseSettings } from "@/lib/supabase/settings";

/** Tells the desktop app where to sign in, so a build of it only has to know this site's address. */
export async function GET() {
  await connection();
  const settings = supabaseSettings();
  const clientId = process.env.COMPOSER_OAUTH_CLIENT_ID;
  if (!settings || !clientId) return new Response("Sign-in isn't set up on this server.", { status: 503 });
  return Response.json({
    authorizeUrl: `${settings.SUPABASE_URL}/auth/v1/oauth/authorize`,
    tokenUrl: `${settings.SUPABASE_URL}/auth/v1/oauth/token`,
    clientId,
    offersChatGpt: offersChatGpt(),
  });
}
