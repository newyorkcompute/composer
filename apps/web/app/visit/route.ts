import { z } from "zod";

import { count } from "@/lib/analytics";
import { limitedJson } from "@/lib/limited-body";

const visitSchema = z.object({
  url: z.url().max(4000),
  referrer: z.union([z.url().max(4000), z.literal("")]),
});

/** Links that we share can carry these, to tell which of them brought someone. */
const CAMPAIGN = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];

/** Counts a page view, which CountVisits reports. */
export async function POST(request: Request) {
  // Other sites can't add to our numbers.
  if (request.headers.get("sec-fetch-site") !== "same-origin") return new Response(null, { status: 403 });
  const visit = visitSchema.safeParse(await limitedJson(request, 50_000)).data;
  if (!visit) return new Response(null, { status: 400 });

  const url = new URL(visit.url);
  const from = visit.referrer ? new URL(visit.referrer) : null;
  const campaign = CAMPAIGN.flatMap((name) => {
    const value = url.searchParams.get(name);
    return value ? [[name, value.slice(0, 200)]] : [];
  });
  await count("$pageview", {
    // The rest of the address can hold sign-in codes and payment numbers.
    $current_url: url.origin + url.pathname,
    $pathname: url.pathname,
    // PostHog's word for when the browser doesn't say. Android apps do, as android-app://<name>.
    $referrer: from ? `${from.protocol}//${from.host}` : "$direct",
    $referring_domain: from?.host ?? "$direct",
    ...Object.fromEntries(campaign),
  });
  return new Response(null, { status: 204 });
}
