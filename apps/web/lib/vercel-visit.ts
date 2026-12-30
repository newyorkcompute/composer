import type { BeforeSendEvent } from "@vercel/analytics/next";

/** What Vercel may count of a visit, or null for someone who asked their browser not to be counted. */
export function vercelVisit(event: BeforeSendEvent): BeforeSendEvent | null {
  const { doNotTrack, globalPrivacyControl } = navigator as Navigator & { globalPrivacyControl?: boolean };
  if (doNotTrack === "1" || globalPrivacyControl) return null;
  // The rest of the address can hold sign-in codes and payment numbers.
  const { origin, pathname } = new URL(event.url);
  return { ...event, url: origin + pathname };
}
