"use client";

import type { ComponentProps, ReactNode } from "react";
import { ShareIcon } from "lucide-react";
import { Button } from "@composer/ui/components/button";
import { useCopy } from "@/components/use-copy";
import { watchMainDownloadButton } from "@/lib/main-download-button";
import { SITE_URL } from "@/lib/site";

/** The name at the end lets us count how many links get opened on a computer. */
const LINK = `${SITE_URL}/?utm_source=phone`;

/**
 * Takes the place of a download button on phones and tablets, which can't open a Mac app. It opens
 * the phone's own share menu, with AirDrop, Messages and mail. A browser without one copies the link.
 */
export function SendToMac({
  variant,
  children,
}: Pick<ComponentProps<typeof Button>, "variant"> & {
  /** Goes beside the button. */
  children?: ReactNode;
}) {
  const { state, copy } = useCopy();

  async function send() {
    const isSent = typeof navigator.share === "function" ? await share() : await copy(LINK);
    if (isSent) navigator.sendBeacon("/api/mac-link-sent");
  }

  async function share() {
    try {
      await navigator.share({ title: "Composer for Mac", url: LINK });
      return true;
    } catch (error) {
      // They closed the menu. Anything else means that there was none, as in some apps' own browsers.
      if (error instanceof DOMException && error.name === "AbortError") return false;
      return copy(LINK);
    }
  }

  return (
    <div className="hidden flex-col items-start gap-3 pointer-coarse:flex">
      <div className="flex flex-wrap gap-2">
        <Button ref={watchMainDownloadButton} variant={variant} size="xl" onClick={() => void send()}>
          <ShareIcon />
          <span aria-live="polite">
            {{ ready: "Send to my Mac", copied: "Link copied", failed: "Couldn’t copy" }[state]}
          </span>
        </Button>
        {children}
      </div>
      <p className="text-sm text-pretty text-muted-foreground">
        Or open heycomposer.com on a Mac with M1 or later.
      </p>
    </div>
  );
}
