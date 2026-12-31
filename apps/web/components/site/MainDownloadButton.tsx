"use client";

import type { ComponentProps } from "react";
import { Button } from "@composer/ui/components/button";
import { HomeDownloadLink } from "@/components/site/HomeDownloadLink";
import { watchMainDownloadButton } from "@/lib/main-download-button";

/** A page's own download button. The header's one stands out while this can't be seen. */
export function MainDownloadButton({ variant }: Pick<ComponentProps<typeof Button>, "variant">) {
  return (
    <Button ref={watchMainDownloadButton} variant={variant} size="xl" render={<HomeDownloadLink />}>
      Download for Mac
    </Button>
  );
}
