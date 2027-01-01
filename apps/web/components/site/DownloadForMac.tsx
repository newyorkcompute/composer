"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, buttonVariants } from "@composer/ui/components/button";
import { cn } from "@composer/ui/lib/utils";
import { InstallDialog } from "@/components/install/InstallDialog";
import { onDownloadRequest } from "@/lib/download-request";
import { watchMainDownloadButton } from "@/lib/main-download-button";

/** The steps open with the download, because macOS blocks the app the first time. */
export function DownloadForMac({ url, children }: { url: string; children?: ReactNode }) {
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
          "h-auto min-h-11 max-w-full flex-wrap gap-y-0 py-1.5 pointer-fine:h-auto pointer-fine:min-h-9",
        )}
        onClick={() => {
          // Tells our own server that someone downloaded it.
          navigator.sendBeacon("/download-click");
          setShowsSteps(true);
        }}
      >
        <AppleLogo />
        Download for Mac
        {/* In sight before the download, because the app doesn't open on an Intel Mac. */}
        <span className="font-normal text-primary-foreground/70">M1 or later</span>
      </a>
      {children}
      {/* Not the dialog's trigger, so that the focus goes back to the button that was pressed. */}
      <Button
        variant="link"
        className="min-h-11 px-0 text-foreground"
        aria-haspopup="dialog"
        onClick={() => setShowsSteps(true)}
      >
        How to install it
      </Button>
      <InstallDialog open={showsSteps} onOpenChange={setShowsSteps} />
    </div>
  );
}

/** From Simple Icons. */
function AppleLogo() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="currentColor">
      <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </svg>
  );
}
