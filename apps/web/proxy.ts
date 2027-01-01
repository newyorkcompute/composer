import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { supabaseSettings } from "@/lib/supabase/settings";

/** Renews a session that is about to run out, since pages can't set cookies themselves. */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const settings = supabaseSettings();
  if (!settings) return response;

  const supabase = createServerClient(settings.SUPABASE_URL, settings.SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(changed, headers) {
        for (const { name, value } of changed) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of changed) response.cookies.set(name, value, options);
        // They keep a CDN from storing one person's cookies and handing them to another.
        for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
      },
    },
  });
  await supabase.auth.getClaims();
  return response;
}

// The rest of the site is the same for everyone, so it skips this. So do the AI routes: the desktop
// app calls them with a token, and Next.js cuts off uploads of over 10 MB that pass through here.
export const config = { matcher: ["/account/:path*", "/oauth/:path*", "/songs/:path*", "/people/:path*", "/profile", "/following", "/api/((?!ai/).*)"] };
