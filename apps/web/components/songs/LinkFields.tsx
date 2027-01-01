"use client";

import { Trash2Icon } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Button } from "@composer/ui/components/button";
import { Input } from "@composer/ui/components/input";

import { LINK_SITE_IDS, LINK_SITES, linkAddress, linkText, siteOf, type LinkSiteId } from "@/lib/songs/link-sites";
import { MAX_LINKS } from "@/lib/songs/profile-settings";

import { LinkSiteLogo } from "./LinkSiteLogo";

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

function problemWith(draft: LinkDraft): string {
  if (isEmpty(draft) || addressOf(draft)) return "";
  if (!draft.site) return "Type a web address, such as yourname.com";
  const { name, example } = LINK_SITES[draft.site];
  return `Type your page on ${name}, such as ${example}`;
}

/** A field for each link, and a button for each site that has none yet. */
export function LinkFields({ drafts, setDrafts }: ReturnType<typeof useLinkDrafts>) {
  const labelId = useId();
  const hintId = useId();
  const nextKey = useRef(drafts.length);
  const addButtons = useRef<HTMLDivElement>(null);
  const isFull = drafts.length >= MAX_LINKS;
  const unused = LINK_SITE_IDS.filter((id) => !drafts.some(({ site }) => site === id));

  function add(site: LinkSiteId | null) {
    const key = nextKey.current;
    nextKey.current += 1;
    setDrafts([...drafts, { key, site, text: "" }]);
  }

  function remove(key: number) {
    setDrafts(drafts.filter((draft) => draft.key !== key));
    // The button that was pressed goes away, and the keyboard would start over at the top.
    addButtons.current?.querySelector("button")?.focus();
  }

  return (
    <div role="group" aria-labelledby={labelId} aria-describedby={hintId} className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <span id={labelId} className="font-medium">
          Links
        </span>
        <span id={hintId} className="text-sm text-muted-foreground">
          {isFull ? `That’s all ${MAX_LINKS}` : `Up to ${MAX_LINKS}`}
        </span>
      </div>
      {drafts.map((draft) => {
        const { name, example } = draft.site ? LINK_SITES[draft.site] : { name: "Website", example: "yourname.com" };
        return (
          <div key={draft.key} className="flex items-center gap-1">
            <div className="relative min-w-0 flex-1">
              <LinkSiteLogo
                site={draft.site}
                className="pointer-events-none absolute inset-s-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                size="xl"
                aria-label={name}
                placeholder={example}
                value={draft.text}
                onChange={(event) => {
                  const text = event.target.value;
                  setDrafts(drafts.map((other) => (other.key === draft.key ? { ...other, text } : other)));
                }}
                // The browser then refuses to send the form, and points at the field.
                ref={(input: HTMLInputElement | null) => input?.setCustomValidity(problemWith(draft))}
                autoFocus={!draft.saved}
                inputMode="url"
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                className="ps-10"
              />
            </div>
            <Button
              variant="quiet"
              size="icon"
              aria-label={`Remove ${name}`}
              className="size-11 rounded-full pointer-fine:size-9"
              onClick={() => remove(draft.key)}
            >
              <Trash2Icon />
            </Button>
          </div>
        );
      })}
      <div ref={addButtons} role="group" aria-label="Add a link" className="flex flex-wrap items-center gap-1.5">
        <span aria-hidden className="me-1 text-sm text-muted-foreground">
          Add
        </span>
        {[...unused, null].map((site) => (
          <Button
            key={site ?? "website"}
            variant="outline"
            size="sm"
            disabled={isFull}
            focusableWhenDisabled
            className="h-9 pointer-fine:h-7"
            onClick={() => add(site)}
          >
            <LinkSiteLogo site={site} />
            {site ? LINK_SITES[site].name : "Website"}
          </Button>
        ))}
      </div>
    </div>
  );
}
