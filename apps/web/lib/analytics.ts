import "server-only";
import { headers } from "next/headers";
import { after, userAgent } from "next/server";

type AnalyticsEvent = "$pageview" | "waitlist joined" | "signed in" | "checkout started" | "checkout finished";

/**
 * Tells PostHog what a visitor did, once the answer is on its way to them. Nobody is recognized for
 * longer than a day: PostHog mixes the address, browser and site with a secret that it deletes after
 * the day, and then drops the address. So this sends no account, email or cookie, and never should.
 */
export async function count(event: AnalyticsEvent, properties: Record<string, unknown> = {}): Promise<void> {
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
  if (!token) return;

  const sent = await headers();
  const { browser, device, isBot, os, ua } = userAgent({ headers: sent });
  // Next.js's list of bots leaves out browsers driven by a program, such as ones that take screenshots.
  const isProgram = isBot || ua.includes("Headless");
  if (isProgram || sent.get("sec-gpc") === "1" || sent.get("dnt") === "1") return;

  const body = JSON.stringify({
    api_key: token,
    event,
    // PostHog puts the day's code for this visitor in its place.
    distinct_id: "$posthog_cookieless",
    timestamp: new Date().toISOString(),
    properties: {
      ...properties,
      $cookieless_mode: true,
      $process_person_profile: false,
      // Without any of these three, PostHog drops the event without saying so.
      $ip: sent.get("x-real-ip") ?? "127.0.0.1",
      $raw_user_agent: ua,
      $host: sent.get("host"),
      $browser: browser.name,
      $os: os.name,
      $device_type: { mobile: "Mobile", tablet: "Tablet" }[device.type ?? ""] ?? "Desktop",
      // PostHog can't look it up, because it drops the address first.
      $geoip_country_code: sent.get("x-vercel-ip-country") ?? undefined,
    },
  });
  after(async () => {
    try {
      const host = process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com";
      const response = await fetch(new URL("/i/v0/e/", host), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) console.error("PostHog refused an event", response.status);
    } catch (error) {
      console.error("PostHog can't be reached", error);
    }
  });
}
