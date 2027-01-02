"use client";

import type { ComponentProps, ReactNode } from "react";
import { Button } from "@composer/ui/components/button";
import { HomeDownloadLink } from "@/components/site/HomeDownloadLink";
import { SendToMac } from "@/components/site/SendToMac";
import { watchMainDownloadButton } from "@/lib/main-download-button";

/** A page's own download button, or on phones and tablets one that sends the link to a Mac. The header's one stands out while none of these can be seen. */
export function MainDownloadButton({
  variant,
  children = "Download for Mac",
}: Pick<ComponentProps<typeof Button>, "variant"> & { children?: ReactNode }) {
  return (
    <>
      <Button
        ref={watchMainDownloadButton}
        variant={variant}
        size="xl"
        className="pointer-coarse:hidden"
        render={<HomeDownloadLink />}
      >
        {children}
      </Button>
      <SendToMac variant={variant} />
    </>
  );
}
