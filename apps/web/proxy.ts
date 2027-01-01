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

// Someone's page can have any name at the top of the site, so this runs there except for the pages named here, which are the
// same for everyone. So are the home page and the blog's posts. The AI routes skip this too: the desktop app calls them with
// a token, and Next.js cuts off uploads of over 10 MB that pass through here.
export const config = {
  matcher: [
    "/account/:path*",
    "/oauth/:path*",
    "/songs/:path*",
    "/:page((?!(?:blog|pricing|privacy|sign-in|terms)(?![a-z0-9-]))[a-z0-9-]+)",
    "/api/((?!ai/).*)",
  ],
};
