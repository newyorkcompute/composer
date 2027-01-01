import { useState } from "react";

import { LINK_SITES, linkAddress, linkText, siteOf, type LinkSiteId } from "@/lib/songs/link-sites";

interface LinkDraft {
  key: number;
  /** Null for a website of one's own. */
  site: LinkSiteId | null;
  text: string;
  /** What was saved, which stays exactly the same unless its text changes. */
  saved?: { text: string; address: string };
}

const isEmpty = ({ text }: LinkDraft) => text.trim() === "";
const addressOf = ({ site, text, saved }: LinkDraft) => (text === saved?.text ? saved.address : linkAddress(text, site));

/** What to save. The form can't be sent with text that is no address, so nothing is left out but empty fields. */
export const addressesOf = (drafts: LinkDraft[]) =>
  drafts.filter((draft) => !isEmpty(draft)).map(addressOf).filter((address) => address !== null);

export function useLinkDrafts(links: string[]) {
  const [drafts, setDrafts] = useState<LinkDraft[]>(() =>
    links.map((address, key) => {
      const text = linkText(address);
      return { key, site: siteOf(address), text, saved: { text, address } };
    }),
  );
  return { drafts, setDrafts };
}

/** What keeps the form from being sent, or nothing. */
export function problemWith(draft: LinkDraft): string {
  if (isEmpty(draft) || addressOf(draft)) return "";
  if (!draft.site) return "Type a web address, such as yourname.com";
  const { name, example } = LINK_SITES[draft.site];
  return `Type your page on ${name}, such as ${example}`;
}
