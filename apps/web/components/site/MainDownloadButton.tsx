"use client";

import type { ComponentProps, ReactNode } from "react";
import { Button } from "@composer/ui/components/button";
import { HomeDownloadLink } from "@/components/site/HomeDownloadLink";
import { watchMainDownloadButton } from "@/lib/main-download-button";

/** A page's own download button. The header's one stands out while none of these can be seen. */
export function MainDownloadButton({
  variant,
  children = "Download for Mac",
}: Pick<ComponentProps<typeof Button>, "variant"> & { children?: ReactNode }) {
  return (
    <Button ref={watchMainDownloadButton} variant={variant} size="xl" render={<HomeDownloadLink />}>
      {children}
    </Button>
  );
}
