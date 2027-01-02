import "server-only";
import { headers } from "next/headers";
import { after, userAgent } from "next/server";

import { sendToPostHog } from "@/lib/posthog";

type AnalyticsEvent =
  | "$pageview"
  | "waitlist joined"
  | "updates joined"
  | "credits joined"
  | "download clicked"
  | "mac link sent"
  | "signed in"
  | "checkout started"
  | "checkout finished";

/** Who is visiting, or null for a program or someone who asked their browser not to be counted. */
export async function countableVisitor() {
  const sent = await headers();
  const { browser, device, isBot, os, ua } = userAgent({ headers: sent });
  // Next.js's list of bots leaves out browsers driven by a program, such as ones that take screenshots.
  const isProgram = isBot || ua.includes("Headless");
  if (isProgram || sent.get("sec-gpc") === "1" || sent.get("dnt") === "1") return null;
  return {
    sent,
    ua,
    /** Says nothing about who they are. */
    kind: {
      $browser: browser.name,
      $os: os.name,
      $device_type: { mobile: "Mobile", tablet: "Tablet" }[device.type ?? ""] ?? "Desktop",
    },
  };
}

/**
 * Tells PostHog what a visitor did, once the answer is on its way to them. Nobody is recognized for
 * longer than a day: PostHog mixes the address, browser and site with a secret that it deletes after
 * the day, and then drops the address. So this sends no account, email or cookie, and never should.
 */
export async function count(event: AnalyticsEvent, properties: Record<string, unknown> = {}): Promise<void> {
  if (!process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN) return;
  const visitor = await countableVisitor();
  if (!visitor) return;

  const { sent, ua, kind } = visitor;
  const timestamp = new Date();
  // PostHog puts the day's code for this visitor in place of the id.
  const body = {
    ...properties,
    ...kind,
    $cookieless_mode: true,
    // Without any of these three, PostHog drops the event without saying so.
    $ip: sent.get("x-real-ip") ?? "127.0.0.1",
    $raw_user_agent: ua,
    $host: sent.get("host"),
    // PostHog can't look it up, because it drops the address first.
    $geoip_country_code: sent.get("x-vercel-ip-country") ?? undefined,
  };
  after(() => sendToPostHog(event, "$posthog_cookieless", body, timestamp));
}
