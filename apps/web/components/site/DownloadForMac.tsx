"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, buttonVariants } from "@composer/ui/components/button";
import { cn } from "@composer/ui/lib/utils";
import { InstallDialog } from "@/components/install/InstallDialog";
import { DownloadForMacLabel } from "@/components/site/DownloadForMacLabel";
import { SendToMac } from "@/components/site/SendToMac";
import { onDownloadRequest } from "@/lib/download-request";
import { watchMainDownloadButton } from "@/lib/main-download-button";

/**
 * The steps open with the download, because macOS blocks the app the first time. Phones and tablets
 * get a button that sends the link to a Mac, with `besideSend` next to it.
 */
export function DownloadForMac({
  url,
  besideSend,
  children,
}: {
  url: string;
  besideSend?: ReactNode;
  children?: ReactNode;
}) {
  const linkRef = useRef<HTMLAnchorElement>(null);
  const [showsSteps, setShowsSteps] = useState(false);

  useEffect(() => onDownloadRequest(() => linkRef.current?.click()), []);
  useEffect(() => watchMainDownloadButton(linkRef.current), []);

  return (
    <div className="flex flex-col items-start gap-3">
      <a
        ref={linkRef}
        href={url}
        // On two lines where one doesn't fit, as in the account page's card on a small phone.
        className={cn(
          buttonVariants({ size: "xl" }),
          "h-auto min-h-11 max-w-full flex-wrap gap-y-0 py-1.5 pointer-fine:h-auto pointer-fine:min-h-9 pointer-coarse:hidden",
        )}
        onClick={() => {
          // Tells our own server that someone downloaded it.
          navigator.sendBeacon("/download-click");
          setShowsSteps(true);
        }}
      >
        <DownloadForMacLabel />
      </a>
      <SendToMac>{besideSend}</SendToMac>
      {children}
      {/* Not the dialog's trigger, so that the focus goes back to the button that was pressed. */}
      <Button
        variant="link"
        className="min-h-11 px-0 text-foreground pointer-coarse:hidden"
        aria-haspopup="dialog"
        onClick={() => setShowsSteps(true)}
      >
        How to install it
      </Button>
      <InstallDialog open={showsSteps} onOpenChange={setShowsSteps} />
    </div>
  );
}
