import { PROFILE_TEXT_LIMITS } from "./profile-settings";

/** "instagram.com/mara" becomes "https://instagram.com/mara". Null for what is no web address. */
export function webAddress(typed: string): string | null {
  const url = URL.parse(/^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`);
  const isWeb = url && (url.protocol === "https:" || url.protocol === "http:");
  // A name before an "@" can make an address look like another site's.
  if (!isWeb || url.username || url.password || !/\.[a-z0-9-]{2,}$/i.test(url.hostname)) return null;
  return url.href.length <= PROFILE_TEXT_LIMITS.link ? url.href : null;
}

/** How a link is shown: without "https://www." and the last "/". */
export const shortAddress = (address: string) => address.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
