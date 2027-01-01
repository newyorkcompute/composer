import { shortAddress, webAddress } from "./links";

interface LinkSite {
  name: string;
  /** Where its pages are. Addresses under these, such as `www.`, count too. */
  hosts: string[];
  /** What goes before someone's name in the address of their page. Without it, only a whole address will do. */
  page?: string;
  /** What goes before someone's name when it is shown. */
  mark?: string;
  example: string;
}

/** Where people have pages that they link to from their profile, in the order they can be added. */
export const LINK_SITES = {
  x: { name: "X", hosts: ["x.com", "twitter.com"], page: "https://x.com/", mark: "@", example: "@you" },
  instagram: {
    name: "Instagram",
    hosts: ["instagram.com"],
    page: "https://instagram.com/",
    mark: "@",
    example: "@you",
  },
  tiktok: { name: "TikTok", hosts: ["tiktok.com"], page: "https://tiktok.com/@", mark: "@", example: "@you" },
  youtube: {
    name: "YouTube",
    hosts: ["youtube.com", "youtu.be"],
    page: "https://youtube.com/@",
    mark: "@",
    example: "@you",
  },
  soundcloud: {
    name: "SoundCloud",
    hosts: ["soundcloud.com"],
    page: "https://soundcloud.com/",
    mark: "",
    example: "your-name",
  },
  spotify: { name: "Spotify", hosts: ["spotify.com"], example: "open.spotify.com/artist/…" },
  bandcamp: { name: "Bandcamp", hosts: ["bandcamp.com"], example: "you.bandcamp.com" },
} satisfies Record<string, LinkSite>;
export type LinkSiteId = keyof typeof LINK_SITES;
export const LINK_SITE_IDS = Object.keys(LINK_SITES) as LinkSiteId[];

const siteWith = (id: LinkSiteId): LinkSite => LINK_SITES[id];

/** Letters, digits, dots, dashes and underscores, as in the names on all of these sites. */
const PERSON_NAME = /^[\w.-]+$/;

/** The site that a link really leads to, or null for any other. */
export function siteOf(address: string): LinkSiteId | null {
  const host = URL.parse(address)?.hostname ?? "";
  const isOn = (site: string) => host === site || host.endsWith(`.${site}`);
  return LINK_SITE_IDS.find((id) => LINK_SITES[id].hosts.some(isOn)) ?? null;
}

/** How a link is shown: "@mara" for her page on Instagram, and the address for anything else. */
export function linkText(address: string): string {
  const shown = shortAddress(address);
  const site = siteOf(address);
  const { page, mark = "" } = site ? siteWith(site) : {};
  const start = page?.replace("https://", "");
  if (!start || !shown.startsWith(start)) return shown;
  const name = shown.slice(start.length);
  return PERSON_NAME.test(name) ? mark + name : shown;
}

/** The address that someone means by a name such as "@mara", or by an address. Null if it isn't one on that site. */
export function linkAddress(typed: string, site: LinkSiteId | null): string | null {
  const text = typed.trim();
  const address = webAddress(text);
  if (!site) return address;
  if (address && siteOf(address) === site) return address;
  const { page } = siteWith(site);
  const name = text.replace(/^@/, "");
  return page && PERSON_NAME.test(name) ? webAddress(page + name) : null;
}
