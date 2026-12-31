"use client";

import { Button } from "@composer/ui/components/button";
import { HomeDownloadLink } from "@/components/site/HomeDownloadLink";
import { useIsMainDownloadButtonOutOfView } from "@/lib/main-download-button";

/** Stands out only while the page's own download button can't be seen. */
export function HeaderDownloadButton({ className }: { className: string }) {
  const standsOut = useIsMainDownloadButtonOutOfView();
  return (
    <Button
      variant={standsOut ? "default" : "outline"}
      size="xl"
      className={className}
      render={<HomeDownloadLink />}
    >
      Download
    </Button>
  );
}
