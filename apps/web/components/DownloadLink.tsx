"use client";

import { DownloadIcon } from "lucide-react";
import { buttonVariants } from "@composer/ui/components/button";
import { cn } from "@composer/ui/lib/utils";

/** Downloads the Mac app, and tells our own server that someone did. */
export function DownloadLink({ url, onDownload }: { url: string; onDownload?: () => void }) {
  return (
    <a
      href={url}
      className={cn(buttonVariants({ size: "xl" }))}
      onClick={() => {
        navigator.sendBeacon("/download-click");
        onDownload?.();
      }}
    >
      <DownloadIcon aria-hidden className="size-5" />
      Download for Mac
    </a>
  );
}
