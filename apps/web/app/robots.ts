import type { MetadataRoute } from "next";

import { SITE_URL } from "@/lib/site";

// Pages that don't belong in a search say so themselves. Blocked here, nobody would read that.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: "/api/" },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
