"use client";

import { ChevronDownIcon } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { DownloadLink } from "@/components/DownloadLink";
import { InstallSteps, MAC_NEEDED } from "@/components/InstallSteps";
import { onDownloadRequest } from "@/lib/download-request";
import { watchMainDownloadButton } from "@/lib/main-download-button";

/** The steps open with the download, because macOS blocks the app the first time. */
export function DownloadForMac({ url, children }: { url: string; children: ReactNode }) {
  const linkRef = useRef<HTMLAnchorElement>(null);
  const stepsRef = useRef<HTMLDetailsElement>(null);

  useEffect(
    () =>
      onDownloadRequest(() => {
        linkRef.current?.click();
        stepsRef.current?.scrollIntoView({ block: "nearest" });
      }),
    [],
  );
  useEffect(() => (linkRef.current ? watchMainDownloadButton(linkRef.current) : undefined), []);

  return (
    <div className="flex flex-col items-start gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <DownloadLink
          ref={linkRef}
          url={url}
          onDownload={() => {
            if (stepsRef.current) stepsRef.current.open = true;
          }}
        />
        {/* In sight before the download, because the app doesn't open on an Intel Mac. */}
        <p className="text-sm text-muted-foreground">M1 or later</p>
      </div>
      {children}
      <details ref={stepsRef} className="group max-w-lg">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-sm font-medium transition-colors hover:text-muted-foreground [&::-webkit-details-marker]:hidden">
          How to install it
          <ChevronDownIcon
            aria-hidden
            className="size-4 transition-transform duration-200 group-open:rotate-180"
          />
        </summary>
        <div className="flex flex-col gap-3 pt-1 text-pretty">
          <p className="text-muted-foreground">{MAC_NEEDED}</p>
          <InstallSteps />
        </div>
      </details>
    </div>
  );
}
